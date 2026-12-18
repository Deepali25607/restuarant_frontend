# Receipt printing

How OrderNow prints bills and kitchen tickets (KOTs), the rules the layout follows, the lessons that make cheap printers work, and the checks to run before shipping a change.

Code: `src/lib/printer/` (layout, rendering, ESC/POS, Bluetooth, outputs) and `src/components/admin/PrinterSettings.jsx` (settings screen). Server: `resto-backend/printerProfiles.js` and the `/admin/printer-profiles` routes.

## Four ways to print

| Method | Where it works | What happens |
| --- | --- | --- |
| Bluetooth printer | Chrome or Edge on Windows, macOS, Linux, ChromeOS and Android, over https (or localhost) | ESC/POS bytes go straight to the printer. No dialog. |
| Print dialog | Every browser | A window holding the receipt image opens; its page is exactly the roll width and the receipt's height. |
| Share to printer app | iPhone and iPad (and other browsers that can share files) | The receipt is shared as a PNG to the printer maker's app. |
| PDF | Every browser | The receipt downloads as a PDF the size of the roll. Also offered as a button whenever any other method fails. |

Each device chooses its own method in **Settings → Printer** (admins) or **Printer** on the cashier desk (everyone).

## Settings

### Printer profiles (shared, on the server)

Every till in the organisation uses the same profiles. Only admins can add, edit, delete or choose the default; everyone else sees them read-only. New organisations start with three; older ones get them the first time the profiles are read.

| Profile | Paper | Prints | Dots | Chars/line | Auto cut |
| --- | --- | --- | --- | --- | --- |
| 2" · 58 mm | 58 mm | 48 mm | 384 | 32 | Off |
| 3" · 80 mm (default) | 80 mm | 72 mm | 576 | 48 | On |
| 4" · 104 mm | 104 mm | 104 mm | 832 | 69 | On |

| Setting | Values | Default |
| --- | --- | --- |
| Printer type | Generic ESC/POS · ESC/POS, image only · Epson TM compatible | Generic ESC/POS |
| Paper size | 58, 80, 104 mm, or custom 40–120 mm | Per profile |
| Format | Image · Modern · Old | Image |
| Characters per line | 16–96 | Print width in dots ÷ 12 |
| Encoding | CP437, CP850, CP858, Windows-1252, CP866, ASCII | CP437 |
| Darkness | 1–5 | 3 |
| Blank lines after printing | 0–10 | 3 |
| Auto cut | On / off | Off on 58 mm, on otherwise |

Changing the paper width resets characters per line to that paper's default unless a value is entered.

### Device settings (this browser only, in localStorage)

| Setting | Default |
| --- | --- |
| Print method | Print dialog |
| Profile on this device | The organisation's default |
| Connected printer | None |
| Remember printer | On |
| Auto connect | On (needs Remember printer) |

## Test tools

- **Test line:** a title plus one row of digits exactly *characters per line* long. If the digits wrap, lower characters per line.
- **Sample bill:** the same bill in Image, Modern and Old, to see which format the printer handles best.
- **Find connection:** connects, lists every channel the printer accepts data on, and lets you **Try** each (it prints "Channel N works") and **Use** the one that printed.
- **Reset to defaults:** puts the profile back to the defaults for its paper (admins; save to apply) and this device back to the print dialog with no printer remembered.
- Test prints use the settings on screen, saved or not.

## Print preview

The preview is the exact 1-bit image the printer would print, drawn at real size: the paper is the roll width in CSS millimetres and the printed area is the printable width. **Fit to panel** scales it down. Image format, the print dialog, PDF and share all print this same image. Text formats (Modern, Old) print in the printer's own font, so letter shapes differ, but every line break and column is identical.

## Receipt layout rules

1. **Header, centred:** restaurant name in bold double size, then address lines, city and state, pincode, phone, GSTIN. Blank fields are left out.
2. A `=` rule, then bill details: `Bill #N` with the date on the right, where it was served (Table 7, Room 101, Takeaway) with the time on the right, and the customer's phone when there is one.
3. A `-` rule, then **items**: the name on the left and the line amount right-aligned on the first line. Long names wrap inside the name column. Under each item: `  2 x ₹160`, then any cooking note as `  * note`.
4. A `-` rule, then **totals** right-aligned: subtotal, discount (shown negative, only when there is one), tax under the restaurant's tax label, tip (only when there is one).
5. A `=` rule, **TOTAL** in bold double size, a `=` rule.
6. **Payment:** "Paid by", then cash received and change when the cashier entered an amount. An unpaid bill says "Payment pending" and, when the restaurant has a payment QR, "SCAN TO PAY ₹X" with the QR at 60% of the width.
7. **Footer, centred:** "Thank you! Visit again." and "Powered by OrderNow".
8. Money is whole rupees with Indian digit grouping (₹1,23,456). Image format prints the ₹ sign; text formats print `Rs.`, because no printer code page has ₹.
9. Words are never split unless one word alone is wider than the line. A pair (label and value) that does not fit on one line puts the value right-aligned on the next line.
10. Double-size text uses two columns per letter, so it wraps at half the characters per line.
11. **KOT:** "KITCHEN ORDER", order number and time, where it goes in double size, then each item as `2 x Name` in bold double size with notes under it, and the item count. No prices.

## Technical lessons (must keep)

These are why cheap printers print reliably. Removing any of them brings back blank, cut-off or garbled prints.

1. **Pair with `acceptAllDevices` and list every known service in `optionalServices`.** Many printers advertise no service, so a service filter never finds them, and Web Bluetooth refuses to open any service not listed at pairing time.
2. **Open the pairing chooser straight from the click.** Browsers only allow `requestDevice()` during a user gesture. Do not `await` anything before it (`printBlocks` decides whether to pair before its first await).
3. **Find a writable characteristic instead of hard-coding one.** Printers expose data on different services; prefer known ones, and let staff pick with Find connection.
4. **Write in small chunks, and fall back to 20 bytes.** Chrome does not report the MTU. Start at 180 bytes; if a write fails, drop to 20 (the minimum every device accepts) and retry the same piece.
5. **One GATT operation at a time.** Two overlapping writes fail with "GATT operation already in progress". All jobs go through one queue.
6. **Pace the data.** Writes without acknowledgement wait 8 ms each. After each image band, wait about 2 ms per dot row, so the head can burn it before the next arrives. Without this, the printer's small buffer overflows and prints garbage or nothing.
7. **Send images in bands of about 1.5 KB.** One large `GS v 0` command overflows cheap printers. Each band is a complete `GS v 0` command.
8. **The image must be exactly the print-head width, in a multiple of 8 dots** (384 / 576 / 832). Wider images wrap and print as noise; narrower ones are fine but waste paper.
9. **Pure black and white only, and thicken the strokes.** Grey anti-aliased edges turn white when converted to 1-bit, so thin letters (l, i, 1) break up. Text is drawn semi-bold with an outline, and darkness moves the threshold.
10. **Draw Latin text one character per grid cell, a little smaller than the cell.** Otherwise wide glyphs spill off the right edge. Joined scripts (Hindi, Bengali) are drawn as whole runs, so letters still join.
11. **Start every job with `ESC @`.** It clears anything left half-received from a failed print.
12. **Fall back to Image whenever text can't print.** If any character is outside the chosen code page (Hindi, Bengali, emoji) or the bill has a picture (pay QR), that receipt goes out as an image, and the cashier is told.
13. **Swap typographic characters before encoding:** `₹` → `Rs.`, curly quotes → straight, `–` and `—` → `-`, `…` → `...`. Strip accents when the code page lacks the letter (é → e). Anything else becomes `?`.
14. **Darkness is printer-specific.** Generic printers use `ESC 7` (heating time); Epson uses `GS ( K` print density. Each ignores the other's command.
15. **Feed, then cut with `GS V 66 0`.** It feeds to the cutter before cutting. Printers without a cutter ignore it; 58 mm profiles default to no cut.
16. **Stay connected after a print.** Disconnecting straight away can cut off the end of the job on printers still emptying their buffer. Wait 200 ms and keep the link open for the next bill.
17. **Retry reconnects.** Printers often refuse the first connection after waking from sleep. Reconnect tries three times with growing delays, using `navigator.bluetooth.getDevices()` so no chooser is needed.
18. **Load the pay QR with `crossOrigin = 'anonymous'` before the click.** A cross-origin image without it "taints" the canvas, and reading the pixels throws. Loading during the click would also lose the user gesture.
19. **Share synchronously on iOS.** Safari only allows `navigator.share()` shortly after the tap, so the receipt image is built and converted to a file without awaiting.
20. **The print dialog page must match the roll.** Set `@page { size: <roll>mm <height>mm; margin: 0 }`, with the height measured from the receipt. Otherwise drivers shrink the receipt or feed a blank A4-length tail.

## Test checklist (before shipping a printing change)

### Automated / on a desktop browser
- [ ] `npx eslint src/lib/printer src/components/admin/PrinterSettings.jsx` and `npx vite build` pass.
- [ ] Settings → Printer shows the three default profiles, with 3" marked default.
- [ ] Changing paper size updates characters per line and the hint (mm and dots); the preview is exactly the printable width (48 / 72 / 104 mm) on the roll width (58 / 80 / 104 mm).
- [ ] Custom width outside 40–120 mm is refused, on screen and by the server.
- [ ] A cashier or manager sees profiles read-only; only an admin can save, add, delete or change the default.
- [ ] Print dialog: the window's `@page` size is the roll width × receipt height and the image is the printable width.
- [ ] PDF downloads at roll size and under about 100 KB.
- [ ] Forcing a Bluetooth failure shows the error with a **Download PDF** button that works.

### With a real Bluetooth printer (one 58 mm and one 80 mm at least)
- [ ] Connect from Settings: the printer appears in the chooser, connects, and its name shows.
- [ ] Test line: the digits fit exactly on one row. If not, adjust characters per line.
- [ ] Sample bill in Image, Modern and Old: all print completely, nothing cut off at the end, no garbage characters.
- [ ] A bill with a Hindi or Bengali dish name prints correctly (as an image) in every format.
- [ ] An unpaid bill prints the pay QR, and a phone can scan it.
- [ ] Darkness 1 and 5 print visibly lighter and darker.
- [ ] Blank lines after printing clear the tear bar; auto cut cuts on printers with a cutter.
- [ ] Find connection lists the channels; Try prints "Channel N works" on the right one.
- [ ] Turn the printer off and on, then print: it reconnects by itself (auto connect).
- [ ] Reload the page, then print: no chooser appears when the printer is remembered.
- [ ] Print three bills quickly in a row: all three print, in order, none mixed together.
- [ ] Print a long bill (20+ items): it prints to the end without stopping or garbling.
- [ ] Forget the printer: the next Bluetooth print opens the chooser.

### Other devices
- [ ] iPhone/iPad: Share to printer app sends a PNG that the printer's app prints at the right width.
- [ ] Android Chrome: Bluetooth printing works as on desktop.
- [ ] Firefox or Safari on a computer: Bluetooth is shown as unavailable with the reason; the print dialog works.
- [ ] Dark mode and a 390 px wide phone: the settings page is readable and nothing overflows.

### Cashier desk
- [ ] The bill shows "profile · method" and opens Printer settings.
- [ ] Print and Print KOT use the device's method; amount received and change appear on the printed bill.

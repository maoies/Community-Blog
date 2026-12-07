# Community Hub — ChatGPT rebuild
IST 256, Lesson 13 L01, Group 1

## Open the site
Open `index.html` from this folder in Chrome or Edge. The demo uses the
files in this folder and needs no installation or database. If your browser
restricts storage for local files, serve this directory with
`python -m http.server 8080` and open `http://localhost:8080`.

## Reproduce the comparison
1. Search for **P101** (Community Reading Guide). Add it to the cart and change
   the quantity to **2**. Move focus away from the quantity box to save it.
   The subtotal is **$9.98** and survives a page refresh in the same browser.
2. Select **Place demo order**. In **Orders & returns**, request one copy back.
   Set **Wrong resource selected** and **Not accessed**. The estimate is
   **$4.99**. Trying to return three copies is blocked.
3. Edit the same request to two copies and select **Save changes**. The return
   card shows **Return changes saved**, the same ID, **2 copies**, and a **$9.98**
   estimated refund. Refresh to verify the saved ID, quantity, and amount.
4. Cancel the request and confirm. The order shows two copies available again.

## Implementation
ChatGPT created the HTML, CSS and JavaScript. The five sample catalog records
and their cover artwork come from Group 1's original L12 project. The original
license notice is included in `Original-L12-License.txt`.

This version saves cart, orders and return requests to browser localStorage.
Demo orders use sample data and no real payments or refunds.

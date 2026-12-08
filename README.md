# Community Hub | IST 256 Lab 12

Community Hub is a digital reading storefront. Its browser pages use Bootstrap,
JavaScript, jQuery, AngularJS, and React. Express serves the pages and routes
JSON requests to Mongoose models backed by MongoDB.

## Presentation versions

- **L12 original.** Run the Node.js and MongoDB application from the root using
  the instructions below. This is the version used in the recorded demo.
- **L13 L01 AI rebuild.** See the [AI rebuild instructions](l13-ai/README.md).
  This static version runs separately and stores demo data in the browser.

## Start on Windows, macOS, or Linux

1. Install Node.js 20.19 or newer and start MongoDB Community Server. With a
   default local setup, MongoDB listens on port 27017. MongoDB Compass can
   browse an existing connection but does not start the server.
2. Open a terminal in the folder containing `package.json` and run:

   ```text
   npm ci
   npm run seed
   npm start
   ```

3. Open <http://localhost:3000>. The terminal displays the database name and
   logs successful operations. In Compass, connect to
   `mongodb://127.0.0.1:27017`.
4. By default the app keeps the L11 database name `community_hub_l11` so existing
   records remain available. Startup moves existing `members` data into the
   required `shopper` collection. Existing shopper records take precedence
   when both collections exist.
5. To use a fresh demonstration database, set MONGODB_URI in the same shell
   before seeding and starting. Example for PowerShell:

   ```powershell
   $env:MONGODB_URI = "mongodb://127.0.0.1:27017/community_hub_l12_demo"
   npm run seed
   npm start
   ```

Use the same database in Compass. All payments, deliveries, and refunds are
simulated. The demo forms use fictional information.

## L12 browser demonstration

1. **Home / Sign Up.** Open the homepage and choose **Sign Up**. Register a
   fictional member (e.g. Casey Reader, casey@example.test, age 21,
   120 Example Road, 8145550112). Reload and find the row. Use **Edit** to
   change the age to 22. **Delete** the test member and confirm.
2. **Product Details / Product Management.** Open **Resources**. Create a
   temporary product with category **Reading**, unit **Download**, and price
   **6.25**. Note its ID. Search that ID, check the product details, change
   its price to **7.25**, refresh, and confirm the changed price.
3. **Shopping Cart.** Add the temporary product, then add P101 (Community
   Reading Guide). On the Cart page set P101 quantity to 2 and save.
   Refresh; remove the temporary product. The remaining total is **$9.98**
   with the original seed catalog. Return to Resources and delete the
   temporary product. Use a fresh demo database for seed prices.
4. **Shipping and Billing.** Choose **Billing** and select **Use demonstration
   details**. Click **Save delivery details**, wait for its confirmation,
   then **Submit billing details**. Record the order number shown.
5. **Returns.** Follow **Request a return** from the billing confirmation.
   Select one copy of P101, select a reason and condition, and submit.
   Expect **$4.99**. Click **Review remaining resources** to see the saved
   request, choose **Edit**, change the quantity to two, and save. The same
   return ID now shows **$9.98**.
6. **Persistence and delete.** Stop Node with Ctrl+C, keep MongoDB running,
   then run `npm start` again. Reload the same Returns URL or look up the same
   order number. The saved return should still be present with zero copies
   available. Cancel the return. It disappears and two copies become
   available again. In Compass, the return ID no longer matches a document
   in `returns`.
7. **React example.** Open **Preferences** to demonstrate the React component
   reading the saved cart. Complete the fictional preferences and show the
   confirmation ID.

Keep the Node terminal and Compass visible when you demonstrate persistence.
Use the same IDs across the browser, terminal logs, and MongoDB documents.

## API and collections

| MongoDB collection | REST routes |
| --- | --- |
| `shopper` | GET/POST /api/shopper; GET/PUT/DELETE /api/shopper/:id. Existing /api/members URLs remain supported. |
| `products` | GET/POST /api/products; GET/PUT/DELETE /api/products/:productId |
| `shopping_cart` | GET/POST /api/cart/:cartId/items; PUT/DELETE /api/cart/:cartId/items/:productId |
| `returns` | POST /api/returns; GET/PUT/DELETE /api/returns/:id |
| `shipping` | POST /api/shipping; GET /api/shipping/:id?cartId=... |
| `billing` | POST /api/billing; GET /api/orders/:id, including saved return summaries |

Return updates use the current `expectedRevision`; deletes pass the same value
as the `revision` query parameter. The storefront handles this automatically.
A stale revision returns 409. Return quantities and amounts come from the
saved order. Deleting a return removes its document and restores availability.
The order retains an internal recovery record so an interrupted write can be
reconciled and a canceled request cannot silently reappear.

## Testing

With MongoDB running, execute `npm test`. This starts independent test
databases and removes them afterwards. The database account needs permission
to create and remove those test databases. Run `npm run test:l12` to focus
on the new scenarios. Use `npm run build` if you edit `public/js/finalization.jsx`.

The `evidence/` folder in the submission archive contains actual browser
captures, MongoDB query results, Node console logs, and test output. The
evidence report and Excel test plan are provided separately.

Slide 9 demonstrates the original L12 return workflow. Slide 10 compares it with the L13 AI rebuild.

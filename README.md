# Community Hub | IST 256 Lab 11

Community Hub is a classroom storefront for digital reading resources. Express
serves the existing frontend from `public/`. Mongoose stores the catalog, cart
lines, delivery details, billing orders, and return requests in MongoDB.
Member registration, reading preferences, and community submission and review
use the same database.

## Run the project

1. Install Node.js 20.19 or newer and start MongoDB Community Server locally.
2. In the directory containing `server.js`, run:

   ```shell
   npm ci
   npm run seed
   node server.js
   ```

3. Open <http://localhost:3000>. The terminal prints the connected database name
   and the URL once the service is ready.
4. In MongoDB Compass, connect to `mongodb://127.0.0.1:27017` and open
   `community_hub_l11`.

The default application URI is
`mongodb://127.0.0.1:27017/community_hub_l11`. Set `MONGODB_URI` before running
the seed script and server to use another database. Use the same value for both.
On Windows PowerShell, for example:

```powershell
$env:MONGODB_URI = "mongodb://127.0.0.1:27017/community_hub_l11_review"
npm ci
npm run seed
node server.js
```

The seed script inserts missing original catalog items from
`public/data/products.json` and can import existing records from the L10
`data/` directory. Existing database edits take precedence. Server startup does
not rerun the import. Once the server runs, use its HTTP URL for the L11 workflow.

## Demonstrate the workflow

1. Open **Products**. Create a disposable resource, reopen it, edit the price,
   and delete it after removing it from your cart.
2. Open **Cart**. Add two copies of **Community Reading Guide (P101)**. Add
   another item and remove it to demonstrate a delete. Refresh to verify the
   remaining line still shows quantity 2 and the total `$9.98`.
3. Open **Billing**. Select **Use demonstration details**, then **Save delivery
   details**. After **Digital delivery saved** appears, submit billing. Copy the
   displayed order number.
4. Open **Request a return**, select one unit of P101, choose a reason and
   condition, and submit. The requested amount should be `$4.99`.
5. Stop and restart Node. Open the same returns URL with its order number.
   Verify **Purchased 2 · Available 1**. In Compass, match the return's
   `orderId` to billing and billing's `shippingId` to shipping.
6. Open **Preferences**, confirm that the selected title came from the
   MongoDB-backed cart, and save a React reading-preferences submission.

Use only the fictional checkout details. The payment form simulates validation
and persists only its masked summary. This classroom project simulates
payment, delivery, and refunds and uses an anonymous cart identifier.

## Core REST routes

| Collection | Methods and paths |
| --- | --- |
| `products` | `GET /api/products`, `POST /api/products`, and `GET`, `PUT`, `DELETE /api/products/:productId` |
| `shopping_cart` | `GET` and `POST /api/cart/:cartId/items`, `PUT` and `DELETE /api/cart/:cartId/items/:productId` |
| `shipping` | `POST /api/shipping`, `GET /api/shipping/:id?cartId=…` |
| `billing` | `POST /api/billing`, `GET /api/orders/:id` |
| `returns` | `POST /api/returns`, `GET /api/returns/:id` |

The product editor uses jQuery AJAX. The cart uses `fetch()` against its API.
AngularJS saves the delivery form with `fetch()` and submits billing and returns
with `$http`. The existing React preferences form uses its jQuery AJAX service.
Mongoose models are in `models/index.js`. Runtime writes go to MongoDB.

## Verify

With MongoDB running, execute `npm test`. The integration tests create and
remove individual test databases on the configured server. Their database
account needs permission to create collections and delete those test
databases. Use `npm run test:l11` to run the checkout persistence test alone.
If you edit `public/js/finalization.jsx`, regenerate its browser bundle with
`npm run build`.

'use strict';

const storageKey = 'community-hub-l13-v1';
const productById = new Map(catalog.map(product => [product.productId, product]));
const categories = [...new Set(catalog.map(product => product.category))].sort();
const byId = id => document.getElementById(id);
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const formatMoney = cents => dollars.format(cents / 100);
const centsFor = product => Math.round(product.price * 100);
const emptyState = () => ({ cart: {}, orders: [] });
const esc = value => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

let canSave = true;
let state = loadState();
let editing;
let returnOpener;
let editedReturnId;

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved?.cart && Array.isArray(saved.orders)) return saved;
  } catch (error) {
    if (error.name !== 'SyntaxError') canSave = false;
  }
  return emptyState();
}

function saveState(message) {
  if (canSave) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      canSave = false;
    }
  }
  const suffix = canSave ? '' : ' Browser storage is unavailable. Changes will last until this page closes.';
  byId('announcement').textContent = message + suffix;
  if (!canSave) {
    document.querySelector('.cart .hint').textContent =
      'Browser storage is unavailable. Changes are kept on this page only.';
  }
  renderCart();
  renderOrders();
}

function renderCatalog() {
  const query = byId('search').value.trim().toLowerCase();
  const selected = byId('category').value;
  const products = catalog.filter(product =>
    (!selected || selected === product.category) &&
    [product.name, product.productId].some(field => field.toLowerCase().includes(query))
  );
  byId('result-count').textContent = `${products.length} ${products.length === 1 ? 'resource' : 'resources'}`;
  byId('products').innerHTML = products.map(product => `
    <li class="product">
      <img src="assets/${esc(product.productId)}.svg" alt="" width="78" height="102">
      <div class="product-body">
        <p class="meta">${esc(product.category)} · ${esc(product.productId)}</p>
        <h3>${esc(product.name)}</h3>
        <p class="description">${esc(product.description)}</p>
        <div class="product-action">
          <strong>${formatMoney(centsFor(product))}</strong>
          <button type="button" class="secondary" data-add="${esc(product.productId)}"
            aria-label="Add ${esc(product.name)} to cart">Add to cart</button>
        </div>
      </div>
    </li>`).join('') || '<li class="surface">No matching resources.</li>';
}

function cartLines() {
  return catalog.filter(product => state.cart[product.productId] > 0).map(product => ({
    id: product.productId, name: product.name, cents: centsFor(product),
    quantity: state.cart[product.productId],
  }));
}

function renderCart() {
  const lines = cartLines();
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  byId('cart-count').textContent = count;
  byId('cart-total').textContent = formatMoney(lines.reduce((sum, line) => sum + line.quantity * line.cents, 0));
  byId('checkout').disabled = !count;
  byId('cart-items').innerHTML = lines.map(line => `
    <div class="cart-line">
      <div>
        <h3>${esc(line.name)}</h3>
        <p class="muted hint">${formatMoney(line.cents)} each</p>
        <button type="button" class="inline-button" data-remove="${esc(line.id)}"
          aria-label="Remove ${esc(line.name)} from cart">Remove</button>
      </div>
      <label>
        <span class="visually-hidden">Quantity for ${esc(line.name)}</span>
        <input type="number" min="1" max="99" step="1" value="${line.quantity}" data-quantity="${esc(line.id)}">
      </label>
    </div>`).join('') || '<p class="muted">Your cart is empty.</p>';
}

function available(order, id, except) {
  const line = order.lines.find(item => item.id === id);
  const reserved = order.returns.filter(record => record.id !== except && record.product === id)
    .reduce((total, record) => total + record.quantity, 0);
  return (line?.quantity || 0) - reserved;
}

function renderOrders() {
  byId('order-list').innerHTML = state.orders.map(order => `
    <article class="surface">
      <div class="order-heading">
        <h3>Order ${esc(order.id)}</h3>
        <strong>${formatMoney(order.lines.reduce((sum, line) => sum + line.quantity * line.cents, 0))}</strong>
      </div>
      ${order.lines.map(line => `
        <div class="order-row">
          <div>
            <strong>${esc(line.name)}</strong>
            <p class="muted">Purchased ${line.quantity} · Available to return ${available(order, line.id)}</p>
          </div>
          <button class="secondary" type="button" data-order="${esc(order.id)}" data-return-product="${esc(line.id)}"
            ${available(order, line.id) === 0 ? 'disabled' : ''}>Request return</button>
        </div>`).join('')}
      ${order.returns.map(record => {
        const line = order.lines.find(item => item.id === record.product);
        return `<div class="return-row" data-saved-return>
          ${record.id === editedReturnId ? `<p class="return-edit-confirmation" data-return-confirmation>
            <strong>${canSave ? 'Return changes saved' : 'Return updated on this page'}</strong>
          </p>` : ''}
          <div>
            <strong>${esc(record.id)} · Requested</strong>
            <p>${esc(line.name)} · ${record.quantity} ${record.quantity === 1 ? 'copy' : 'copies'} · ${formatMoney(line.cents * record.quantity)} estimated refund</p>
            <p class="muted">${esc(record.reason)} · ${esc(record.condition)}</p>
          </div>
          <div class="return-actions">
            <button class="secondary" type="button" data-order="${esc(order.id)}" data-edit="${esc(record.id)}">Edit request</button>
            <button class="secondary" type="button" data-order="${esc(order.id)}" data-cancel="${esc(record.id)}">Cancel request</button>
          </div>
        </div>`;
      }).join('')}
    </article>`).join('') || '<p class="surface muted">Place a demo order to view it here and request a return.</p>';
}

function makeId(prefix) {
  const token = crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8, '0').toUpperCase();
  return `${prefix}-${token}`;
}

function updateQuote() {
  const quantity = byId('return-quantity').valueAsNumber;
  byId('refund-quote').textContent = formatMoney(Number.isInteger(quantity) && quantity > 0 ? quantity * editing.line.cents : 0);
}

function openReturn(order, product, record, opener) {
  const line = order.lines.find(item => item.id === product);
  const max = available(order, product, record?.id);
  if (!line || max < 1) return;
  editing = { orderId: order.id, line, record };
  returnOpener = opener;
  byId('return-form').reset();
  byId('edit-title').textContent = record ? 'Edit return request' : 'Request a return';
  byId('edit-description').textContent = `${line.name} · up to ${max} ${max === 1 ? 'copy' : 'copies'}`;
  byId('return-quantity').max = max;
  byId('return-quantity').value = record?.quantity ?? 1;
  byId('return-reason').value = record?.reason ?? '';
  byId('return-condition').value = record?.condition ?? '';
  byId('save-return').textContent = record ? 'Save changes' : 'Submit request';
  byId('form-error').textContent = '';
  updateQuote();
  byId('return-dialog').showModal();
}

byId('category').append(...categories.map(value => new Option(value, value)));
byId('search').addEventListener('input', renderCatalog);
byId('category').addEventListener('change', renderCatalog);
byId('products').addEventListener('click', event => {
  const id = event.target.closest('[data-add]')?.dataset.add;
  if (!id) return;
  const quantity = (state.cart[id] || 0) + 1;
  if (quantity > 99) {
    byId('announcement').textContent = 'The cart already has the maximum of 99 copies.';
    return;
  }
  state.cart[id] = quantity;
  saveState(`${productById.get(id).name} added. ${quantity} in cart.`);
});

byId('cart-items').addEventListener('change', event => {
  const id = event.target.dataset.quantity;
  if (!id) return;
  const quantity = event.target.valueAsNumber;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
    event.target.value = state.cart[id];
    byId('announcement').textContent = 'Choose a whole number between 1 and 99.';
    return;
  }
  state.cart[id] = quantity;
  saveState('Cart quantity updated.');
});

byId('cart-items').addEventListener('click', event => {
  const id = event.target.closest('[data-remove]')?.dataset.remove;
  if (!id) return;
  delete state.cart[id];
  saveState('Resource removed from the cart.');
  (byId('cart-items').querySelector('button') || document.querySelector('.cart-link')).focus();
});

byId('checkout').addEventListener('click', () => {
  const lines = cartLines();
  if (!lines.length) return;
  const id = makeId('ORD');
  state.orders.unshift({ id, lines, returns: [] });
  state.cart = {};
  saveState(`Demo order ${id} created.`);
  byId('orders-title').focus();
  byId('orders').scrollIntoView();
});

byId('order-list').addEventListener('click', event => {
  const button = event.target.closest('button[data-order]');
  if (!button) return;
  const order = state.orders.find(item => item.id === button.dataset.order);
  if (!order) return;
  const { edit, cancel, returnProduct } = button.dataset;
  if (returnProduct) openReturn(order, returnProduct, undefined, button);
  if (edit) {
    const record = order.returns.find(item => item.id === edit);
    if (record) openReturn(order, record.product, record, button);
  }
  if (cancel && window.confirm('Cancel this return request?')) {
    order.returns = order.returns.filter(item => item.id !== cancel);
    if (editedReturnId === cancel) editedReturnId = undefined;
    saveState(`Return ${cancel} canceled. Copies are available again.`);
    byId('orders-title').focus();
  }
});

byId('return-quantity').addEventListener('input', updateQuote);
byId('close-dialog').addEventListener('click', () => byId('return-dialog').close());
byId('return-dialog').addEventListener('close', () => {
  if (returnOpener?.isConnected) returnOpener.focus();
  else byId('orders-title').focus();
});

byId('return-form').addEventListener('submit', event => {
  event.preventDefault();
  const order = state.orders.find(item => item.id === editing.orderId);
  const record = editing.record && order?.returns.find(item => item.id === editing.record.id);
  const limit = order ? available(order, editing.line.id, record?.id) : 0;
  const quantity = byId('return-quantity').valueAsNumber;
  if (!order || (editing.record && !record) || !Number.isInteger(quantity) || quantity < 1 || quantity > limit) {
    byId('form-error').textContent = 'The available quantity changed. Close this form and reopen the request.';
    return;
  }
  const updated = {
    id: record?.id ?? makeId('RET'),
    product: editing.line.id,
    quantity,
    reason: byId('return-reason').value,
    condition: byId('return-condition').value,
  };
  if (record) order.returns[order.returns.indexOf(record)] = updated;
  else order.returns.push(updated);
  editedReturnId = record?.id;
  const copies = `${quantity} ${quantity === 1 ? 'copy' : 'copies'}`;
  const estimate = formatMoney(editing.line.cents * quantity);
  saveState(`Return ${updated.id} ${record ? 'updated' : 'requested'} for ${copies}. Estimated refund ${estimate}.`);
  byId('return-dialog').close();
});

window.addEventListener('storage', event => {
  if (event.key === storageKey || event.key === null) {
    state = loadState();
    editedReturnId = undefined;
    renderCart();
    renderOrders();
  }
});

renderCatalog();
renderCart();
renderOrders();

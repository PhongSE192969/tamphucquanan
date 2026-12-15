// Explicit local setup only. Uses the real API and preserves existing records.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const root = fileURLToPath(new URL('../', import.meta.url));
const config = dotenv.parse(fs.readFileSync(path.join(root, '.env')));
const secrets = dotenv.parse(fs.readFileSync(path.join(root, '.env.local')));
const database = new URL(config.DATABASE_URL);
if (process.env.NODE_ENV === 'production' || config.NODE_ENV === 'production' ||
  !['localhost', '127.0.0.1'].includes(database.hostname) ||
  database.port !== '5433' || database.pathname !== '/qr_restaurant') {
  throw new Error('This setup is restricted to the project local database on port 5433.');
}

const origin = 'http://localhost:5173';
const api = `${origin}/api/v1`;
const staff = [
  { key: 'MANAGER', username: 'quanly', fullName: 'Quản lý kiểm thử', roleCode: 'MANAGER' },
  { key: 'CASHIER', username: 'thungan', fullName: 'Thu ngân kiểm thử', roleCode: 'CASHIER_STAFF' },
  { key: 'KITCHEN', username: 'bep', fullName: 'Nhân viên bếp kiểm thử', roleCode: 'KITCHEN_STAFF' },
];
for (const key of ['OWNER', ...staff.map((entry) => entry.key)]) {
  if (!secrets[`LOCAL_${key}_USERNAME`] || !secrets[`LOCAL_${key}_PASSWORD`]) {
    throw new Error(`Missing LOCAL_${key} credentials in the private .env.local file.`);
  }
}
for (const entry of staff) {
  if (secrets[`LOCAL_${entry.key}_USERNAME`] !== entry.username) {
    throw new Error(`Configured username does not match the ${entry.key} test account.`);
  }
}

async function request(endpoint, { token, body, method = 'GET', expected = 200 } = {}) {
  const response = await fetch(`${api}${endpoint}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const payload = await response.json();
  if (response.status !== expected || payload.success === false) {
    throw new Error(`${method} ${endpoint.split('?')[0]}: HTTP ${response.status}, ${payload.error?.code || 'API_ERROR'}`);
  }
  return payload.data;
}

async function login(key) {
  return request('/auth/login', { method: 'POST', body: {
    username: secrets[`LOCAL_${key}_USERNAME`], password: secrets[`LOCAL_${key}_PASSWORD`],
  } });
}

const health = await request('/health');
if (health.service !== 'qr-smart-restaurant-api' || !health.supabaseConnected) {
  throw new Error('The real database-backed application must be running.');
}
const owner = await login('OWNER');
if (owner.user.roleCode !== 'OWNER') throw new Error('An owner account is required.');
const token = owner.token;
const created = { employees: 0, categories: 0, items: 0, tables: 0 };
const { employees } = await request('/employees', { token });

for (const entry of staff) {
  const existing = employees.find((user) => user.username.toLowerCase() === entry.username);
  if (existing && (existing.roleCode !== entry.roleCode || !existing.isActive)) {
    throw new Error(`Existing account ${entry.username} has a different role/status and was preserved.`);
  }
  if (!existing) {
    await request('/employees', { token, method: 'POST', expected: 201, body: {
      username: entry.username, fullName: entry.fullName, roleCode: entry.roleCode,
      password: secrets[`LOCAL_${entry.key}_PASSWORD`],
    } });
    created.employees += 1;
  }
  const authenticated = await login(entry.key);
  if (authenticated.user.roleCode !== entry.roleCode) throw new Error(`Role check failed for ${entry.username}.`);
}

const categoryDefinitions = [
  { code: 'THUC_DON', nameVi: 'Thực đơn', sortOrder: 1 },
  { code: 'KHAI_VI', nameVi: 'Khai vị & gỏi', sortOrder: 2 },
  { code: 'MON_CHINH', nameVi: 'Món chính & lẩu', sortOrder: 3 },
  { code: 'RAU_CANH', nameVi: 'Rau & canh', sortOrder: 4 },
  { code: 'DO_UONG', nameVi: 'Đồ uống', sortOrder: 5 },
];
const menu = await request('/menu/admin', { token });
const categories = new Map(menu.categories.map((category) => [category.code, category]));
for (const definition of categoryDefinitions) {
  if (categories.has(definition.code)) continue;
  const { category } = await request('/menu/categories', { token, method: 'POST', expected: 201, body: definition });
  categories.set(definition.code, category);
  created.categories += 1;
}

const dishes = [
  { sku: 'TP-COM-GIA-DINH', category: 'THUC_DON', nameVi: 'Mâm cơm Tâm Phúc (2 người)', descriptionVi: 'Cá kho tộ, rau muống xào tỏi, canh rau củ và cơm trắng cho bữa ăn cùng nhau.', priceVnd: 180000, imageUrl: '/images/vietnamese-table.jpg', prepTimeMinutes: 20 },
  { sku: 'TP-GOI-CUON', category: 'KHAI_VI', nameVi: 'Gỏi cuốn tôm thịt (4 cuốn)', descriptionVi: 'Bánh tráng cuốn tôm, thịt, bún và rau thơm, dùng cùng nước chấm riêng.', priceVnd: 55000, imageUrl: '/images/fresh-rolls.jpg', prepTimeMinutes: 8 },
  { sku: 'TP-COM-CHIEN-HS', category: 'THUC_DON', nameVi: 'Cơm chiên hải sản', descriptionVi: 'Cơm chiên tơi cùng tôm, mực, trứng và rau củ, thêm hành lá thơm.', priceVnd: 85000, imageUrl: '/images/menu/fried-rice.jpg', prepTimeMinutes: 12 },
  { sku: 'TP-LAU-THAI-HS', category: 'MON_CHINH', nameVi: 'Lẩu Thái hải sản (2–3 người)', descriptionVi: 'Nước lẩu chua cay với tôm, mực, nghêu, nấm và rau, ăn kèm bún tươi.', priceVnd: 250000, imageUrl: '/images/menu/seafood-hotpot.jpg', prepTimeMinutes: 20 },
  { sku: 'TP-GA-MAT-ONG', category: 'MON_CHINH', nameVi: 'Gà nướng mật ong (nửa con)', descriptionVi: 'Gà nướng da vàng, ướp mật ong và lá chanh, dùng cùng dưa leo và nước chấm.', priceVnd: 145000, imageUrl: '/images/menu/honey-chicken.jpg', prepTimeMinutes: 18 },
  { sku: 'TP-RAU-MUONG', category: 'RAU_CANH', nameVi: 'Rau muống xào tỏi', descriptionVi: 'Rau muống xào lửa lớn, cọng giòn xanh, thêm tỏi vàng thơm.', priceVnd: 45000, imageUrl: '/images/menu/garlic-greens.jpg', prepTimeMinutes: 7 },
  { sku: 'TP-TRA-DAO', category: 'DO_UONG', nameVi: 'Trà đào cam sả', descriptionVi: 'Trà đào mát lạnh với đào miếng, cam tươi và sả, có thể ghi chú ít đường hoặc ít đá.', priceVnd: 35000, imageUrl: '/images/menu/peach-tea.jpg', prepTimeMinutes: 5 },
  { sku: 'TP-CHANH-DAY', category: 'DO_UONG', nameVi: 'Nước chanh dây', descriptionVi: 'Chanh dây pha cùng đá, vị chua ngọt dịu; có thể yêu cầu để riêng đá.', priceVnd: 30000, imageUrl: '/images/menu/passionfruit-juice.jpg', prepTimeMinutes: 5 },
];
const existingSkus = new Set(menu.items.map((item) => item.sku));
for (const { category, ...dish } of dishes) {
  if (existingSkus.has(dish.sku)) continue;
  if (!fs.existsSync(path.join(root, 'apps/web/public', dish.imageUrl))) throw new Error(`Missing image for ${dish.sku}.`);
  await request('/menu/items', { token, method: 'POST', expected: 201, body: {
    ...dish, categoryId: categories.get(category).id, availabilityStatus: 'AVAILABLE',
  } });
  created.items += 1;
}

const tableEndpoint = `/tables?baseUrl=${encodeURIComponent(origin)}`;
const initialTables = await request(tableEndpoint, { token });
const tableCodes = new Set(initialTables.tables.map((table) => table.tableCode));
const wantedTables = Array.from({ length: 6 }, (_, index) => `A${String(index + 1).padStart(2, '0')}`);
for (const tableCode of wantedTables) {
  if (tableCodes.has(tableCode)) continue;
  await request('/tables', { token, method: 'POST', expected: 201, body: {
    tableCode, tableNameVi: `Bàn ${tableCode}`, areaNameVi: 'Khu A', seatCapacity: 4,
  } });
  created.tables += 1;
}

const finalMenu = await request('/menu/admin', { token });
const finalTables = await request(tableEndpoint, { token });
const accessRows = [{ key: 'OWNER', label: 'Chủ quán' }, { key: 'MANAGER', label: 'Quản lý' }, { key: 'CASHIER', label: 'Thu ngân / Phục vụ' }, { key: 'KITCHEN', label: 'Bếp' }]
  .map(({ key, label }) => `| ${label} | ${secrets[`LOCAL_${key}_USERNAME`]} | \`${secrets[`LOCAL_${key}_PASSWORD`]}\` |`);
const tableLinks = finalTables.tables.filter((table) => wantedTables.includes(table.tableCode))
  .map((table) => `- [Mở giao diện khách ${table.tableCode}](${table.qrScanUrl})`);
const guide = [
  '# Tài khoản và dữ liệu kiểm thử local', '', `Đăng nhập: ${origin}/login`, '',
  '| Vai trò | Tài khoản | Mật khẩu |', '| --- | --- | --- |', ...accessRows, '',
  '## Giao diện khách theo mã QR bàn', '', 'Khách không cần tài khoản. Các liên kết dưới đây chứa mã QR hợp lệ của bàn.', '', ...tableLinks, '',
  '## Test các vai trò', '',
  '1. Dùng profile/trình duyệt riêng khi đăng nhập đồng thời nhiều vai trò; các tab cùng profile dùng chung thông tin đăng nhập.',
  '2. Chủ quán/thu ngân mở ca, khách mở liên kết bàn và gửi món.',
  '3. Thu ngân xác nhận bàn nếu hệ thống yêu cầu; bếp tiếp nhận và cập nhật chế biến.',
  '4. Khách gọi thêm hoặc khai báo tiền mặt; thu ngân xác nhận số tiền thực nhận và tiền thừa.',
  '5. VietQR cần cấu hình tài khoản ngân hàng nhận tiền thật. Bộ dữ liệu này không tạo tài khoản ngân hàng giả hoặc giao dịch đã thanh toán.', '',
  'Thông tin đăng nhập và mã QR trong tệp này chỉ lưu cục bộ, không đưa lên Git.', '',
];
// Keep the credential-bearing guide outside Vite's workspace file access.
const privateDirectory = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'TamPhuc');
const privateGuide = path.join(privateDirectory, 'LOCAL_TEST_ACCESS.md');
fs.mkdirSync(privateDirectory, { recursive: true });
fs.writeFileSync(privateGuide, guide.join('\n'), { mode: 0o600 });
fs.mkdirSync(path.join(root, 'backups'), { recursive: true });
fs.writeFileSync(path.join(root, 'backups/LOCAL_TEST_ACCESS.md'), `# Thông tin kiểm thử local\n\nBảng tài khoản và liên kết QR được lưu ngoài thư mục web tại:\n\n${privateGuide}\n`, { mode: 0o600 });
console.log(JSON.stringify({ created, totals: { categories: finalMenu.categories.length, menuItems: finalMenu.items.length, tables: finalTables.tables.length }, accountsVerified: staff.map(({ username, roleCode }) => ({ username, roleCode })), privateGuide }));

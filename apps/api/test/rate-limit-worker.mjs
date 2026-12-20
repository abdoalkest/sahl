/** One of the two processes the rate-limit test runs side by side. */
const BASE = process.env.API_BASE ?? 'http://localhost:4000/api/v1';
const count = Number(process.argv[2] ?? 8);
const codes = [];
for (let i = 0; i < count; i += 1) {
  const response = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { origin: 'http://localhost:5173', 'content-type': 'application/json' },
    body: JSON.stringify({ email: `worker-${process.pid}-${i}@example.invalid`, password: 'wrong-password' }),
  });
  codes.push(response.status);
}
process.stdout.write(codes.join(','));

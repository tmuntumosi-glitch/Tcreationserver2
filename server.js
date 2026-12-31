// Dépôt GitHub :  server.js  package.json  apks/<nom>/ (meta.json, app.apk, logo.png, photo1.jpg, photo2.jpg, photo3.jpg, demo.mp4)
// Variables Render : PAYMENT_MESSAGE, CODES (ex : gestion:AB12CD,gestion:XY98ZT)
const express = require('express'), cors = require('cors');
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, 'apks');
const app = express();
// PAGE_URL (variable Render) : adresse de votre page, ex : https://ton-site.com
app.use(cors({ origin: process.env.PAGE_URL || '*' }), express.json());

function read(slug) {
  if (!/^[a-z0-9_-]+$/.test(slug)) return null;
  const dir = path.join(ROOT, slug);
  try {
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
    const files = fs.readdirSync(dir);
    const apk = files.includes(m.apk) ? m.apk : files.find(f => f.toLowerCase().endsWith('.apk'));
    if (!apk && !m.apkUrl) return null; // fichier dans la poche, ou lien dans meta.json
    const media = n => {
      const key = n === 'demo' ? 'video' : n;
      const f = files.includes(m[key]) && /\.(png|jpe?g|webp|mp4|webm)$/i.test(m[key])
        ? m[key] : files.find(x => x.toLowerCase().startsWith(n + '.'));
      return f ? `/media/${slug}/${encodeURIComponent(f)}` : '';
    };
    const size = apk ? fs.statSync(path.join(dir, apk)).size : 0;
    return {
      slug, name: m.name || slug, version: m.version || '', price: m.price || '', desc: m.desc || '',
      fileName: apk || `${slug}.apk`, sizeBytes: size,
      sizeFormatted: apk ? (size / 1048576).toFixed(2) + ' Mo' : (m.size || ''),
      logo: media('logo'), video: media('demo'),
      photos: [1, 2, 3].map(i => media('photo' + i)).filter(Boolean),
      file: apk ? path.join(dir, apk) : null, url: m.apkUrl || ''
    };
  } catch (e) { console.error(slug, e.message); return null; }
}

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.get('/api/status', (req, res) => res.json({ status: 'online' }));

app.get('/api/apks', (req, res) => {
  const slugs = fs.existsSync(ROOT) ? fs.readdirSync(ROOT) : [];
  res.json(slugs.map(read).filter(Boolean).map(({ file, url, ...a }, i) => ({ id: i + 1, ...a })));
});

// Seuls les images et la vidéo sont publics, jamais l'APK
app.get('/media/:slug/:name', (req, res) => {
  const { slug, name } = req.params;
  if (!/^[a-z0-9_-]+$/.test(slug) || !/^[^\/\\]+\.(png|jpe?g|webp|mp4|webm)$/i.test(name)) return res.sendStatus(404);
  res.sendFile(path.join(ROOT, slug, name));
});

const tokens = new Map();
app.post('/api/apk/:slug/verify', (req, res) => {
  const a = read(req.params.slug);
  if (!a) return res.status(404).json({ message: 'APK introuvable' });
  const code = (req.body || {}).code;
  const codes = (process.env.CODES || '').split(',').map(c => c.trim());
  if (a.price && !codes.includes(`${a.slug}:${code}`))
    return res.status(402).json({ paymentRequired: true,
      message: code ? 'Code invalide' : `${a.name} v${a.version} coûte ${a.price}. ${process.env.PAYMENT_MESSAGE || 'Contactez-nous pour payer.'}` });
  const token = crypto.randomUUID();
  tokens.set(token, { slug: a.slug, end: Date.now() + 5 * 60000 });
  res.json({ ok: true, downloadUrl: `/api/apk/${a.slug}/download?token=${token}` });
});

app.get('/api/apk/:slug/download', (req, res) => {
  const t = tokens.get(req.query.token), a = read(req.params.slug);
  if (!t || !a || t.slug !== a.slug || t.end < Date.now()) return res.status(403).send('Lien expiré');
  if (!a.file) return res.redirect(a.url);
  res.type('application/vnd.android.package-archive');
  res.download(a.file, a.fileName);
});

app.listen(process.env.PORT || 3000);

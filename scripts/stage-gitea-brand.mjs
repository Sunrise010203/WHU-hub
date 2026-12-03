import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const brand = path.join(root, 'ops/gitea-custom');
const revision = (...files) => {
  const hash = createHash('sha256');
  for (const file of files) hash.update(file);
  return hash.digest('hex').slice(0, 16);
};

export function stageGiteaBrand(destination, portalOrigin) {
  const portal = new URL(portalOrigin);
  if (!['https:', 'http:'].includes(portal.protocol) || portal.origin !== portalOrigin ||
      (portal.protocol === 'http:' && !['127.0.0.1', 'localhost', '[::1]'].includes(portal.hostname))) {
    throw new Error('请提供正式 HTTPS 门户来源，或隔离测试的本机 HTTP 来源。不包含路径或凭据。');
  }
  const templateDir = path.join(destination, 'templates/custom');
  const destAssets = path.join(destination, 'public/assets');
  fs.mkdirSync(templateDir, { recursive: true });
  fs.cpSync(path.join(brand, 'public'), path.join(destination, 'public'), { recursive: true });
  fs.cpSync(path.join(brand, 'options'), path.join(destination, 'options'), { recursive: true });
  const palette = fs.readFileSync(path.join(destAssets, 'css/theme-luojia.css'));
  const identity = fs.readFileSync(path.join(destAssets, 'css/luojia-identity.css'));
  const crest = fs.readFileSync(path.join(root, 'public/whu-identity/crest.png'));
  const themeVersion = revision(palette), identityVersion = revision(identity, crest);
  fs.writeFileSync(path.join(destAssets, 'css', 'luojia-palette-' + themeVersion + '.css'), palette);
  fs.writeFileSync(path.join(destAssets, 'css', 'luojia-identity-' + identityVersion + '.css'), identity);
  fs.writeFileSync(path.join(destAssets, 'img', 'luojia-crest-' + identityVersion + '.png'), crest);
  for (const file of ['extra_links.tmpl', 'extra_tabs.tmpl', 'header.tmpl', 'body_inner_pre.tmpl']) {
    const text = fs.readFileSync(path.join(brand, 'templates/custom', file + '.example'), 'utf8');
    fs.writeFileSync(path.join(templateDir, file), text.replaceAll('__PORTAL_ORIGIN__', portalOrigin)
      .replaceAll('__THEME_REVISION__', themeVersion).replaceAll('__IDENTITY_REVISION__', identityVersion));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , output, portal] = process.argv;
  if (!output || !portal) throw new Error('用法：node scripts/stage-gitea-brand.mjs <暂存目录> <门户来源>');
  stageGiteaBrand(path.resolve(output), portal);
}

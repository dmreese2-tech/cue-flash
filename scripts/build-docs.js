// Builds the GitHub Pages site in docs/ from public/:
//   docs/control.html, docs/display.html, docs/js, docs/assets  (demo copies)
//   docs/js/config.js                                          (transport: demo)
//   docs/downloads/Upstage-Cue-Flash-<version>.zip + SHA256SUMS.txt
// docs/index.html and docs/demo.html are written by hand and left alone.
// Run: npm run build:docs   (needs the zip command)
var fs = require('fs');
var path = require('path');
var crypto = require('crypto');
var cp = require('child_process');

var root = path.join(__dirname, '..');
var pub = path.join(root, 'public');
var docs = path.join(root, 'docs');
var version = require(path.join(root, 'package.json')).version;

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  fs.readdirSync(src, { withFileTypes: true }).forEach(function (e) {
    var s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d); else fs.copyFileSync(s, d);
  });
}

['control.html', 'display.html'].forEach(function (f) { fs.copyFileSync(path.join(pub, f), path.join(docs, f)); });
fs.rmSync(path.join(docs, 'assets'), { recursive: true, force: true });
fs.rmSync(path.join(docs, 'js'), { recursive: true, force: true });
copyDir(path.join(pub, 'assets'), path.join(docs, 'assets'));
copyDir(path.join(pub, 'js'), path.join(docs, 'js'));
fs.writeFileSync(path.join(docs, 'js', 'config.js'),
  "/* GitHub Pages demo: no server. Pages in the same browser talk to each\n" +
  "   other directly, and the control panel runs the hub itself. */\n" +
  "window.CUEFLASH_CONFIG = { transport: 'demo' };\n");

// Download: the files a booth computer needs to run the server.
var out = path.join(docs, 'downloads');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
var name = 'Upstage-Cue-Flash-' + version;
var stage = path.join(root, '.build', name);
fs.rmSync(path.join(root, '.build'), { recursive: true, force: true });
fs.mkdirSync(stage, { recursive: true });
['server.js', 'package.json', 'package-lock.json', 'README.md', 'WINDOWS-STARTUP.md',
 'install-service.js', 'uninstall-service.js', 'Start Cue Flash.bat', 'Start Cue Flash.command', 'start-cueflash.sh']
  .forEach(function (f) { fs.copyFileSync(path.join(root, f), path.join(stage, f)); });
copyDir(pub, path.join(stage, 'public'));
var zipPath = path.join(out, name + '.zip');
cp.execFileSync('zip', ['-q', '-r', '-X', zipPath, name], { cwd: path.join(root, '.build') });
fs.rmSync(path.join(root, '.build'), { recursive: true, force: true });
var sum = crypto.createHash('sha256').update(fs.readFileSync(zipPath)).digest('hex');
fs.writeFileSync(path.join(out, 'SHA256SUMS.txt'), sum + '  ' + name + '.zip\n');
console.log('docs/ built for Cue Flash ' + version + ' (' + name + '.zip ' + sum.slice(0, 12) + '...)');

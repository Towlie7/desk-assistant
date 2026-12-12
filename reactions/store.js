// What her reactions must remember over a restart (how often she spoke today, when she last saw you, her
// recent lines), as reactions.json in the settings folder. Written through a temp file and a rename; a file
// that cannot be read is kept as reactions.json.bad and she starts fresh.

const fs = require('fs');

function createStore(file, { log = console.warn } = {}) {
  return {
    load() {
      let raw;
      try { raw = fs.readFileSync(file, 'utf8'); } catch { return {}; }   // none yet
      try {
        const j = JSON.parse(raw);
        if (j && typeof j === 'object' && !Array.isArray(j)) return j;
      } catch { /* below */ }
      log('[reactions] reactions.json could not be read; kept it as reactions.json.bad');
      try { fs.renameSync(file, file + '.bad'); } catch { /* it is replaced on the next save */ }
      return {};
    },
    save(data) {
      fs.writeFileSync(file + '.tmp', JSON.stringify(data), 'utf8');
      fs.renameSync(file + '.tmp', file);
    }
  };
}

module.exports = { createStore };

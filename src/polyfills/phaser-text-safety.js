// src/polyfills/phaser-text-safety.js
// Безопасные обёртки для Phaser.Text, чтобы не падать на пустых стилях/удалённых объектах.
// Идемпотентный: можно вызывать хоть десять раз.

export default function installPhaserTextSafety() {
  const P = window.Phaser;
  if (!P || !P.GameObjects || !P.GameObjects.Text) return;
  const T = P.GameObjects.Text;
  if (T.__SAFE_PATCHED__) return;

  const TextStyleCtor =
    P.GameObjects.TextStyle ||
    (P.GameObjects.Components && P.GameObjects.Components.TextStyle) ||
    null;

  const origSetText = T.prototype.setText;
  const origUpdateText = T.prototype.updateText;

  // Нормализация входа (строка/массив/null/число и т.п.)
  const toSafeString = (v) => {
    if (v == null) return '';
    if (Array.isArray(v)) return v.join('\n');
    return String(v);
  };

  // Иногда текст обновляют после destroy(). Просто выходим.
  const isAlive = (obj) => !!(obj && obj.scene && !obj.destroyed);

  // Страховка на случай отсутствия this.style (встречается внутри конструктора на части сборок)
  function ensureStyle(obj) {
    if (obj.style) return;
    if (!TextStyleCtor) return;
    try { obj.style = new TextStyleCtor(obj, {}); } catch (_) {}
  }

  // 1) setText — не рушим стек, гарантируем строку и style
  T.prototype.setText = function safeSetText(value) {
    if (!isAlive(this)) return this;
    value = toSafeString(value);
    try {
      ensureStyle(this);
      return origSetText.call(this, value);
    } catch (e) {
      // второй шанс: ещё раз создадим style и попробуем
      try {
        ensureStyle(this);
        return origSetText.call(this, value);
      } catch (_) {
        // в крайнем случае — молча игнорируем
        return this;
      }
    }
  };

  // 2) updateText — не падаем, если style ещё не создан/уже удалён canvas/context
  T.prototype.updateText = function safeUpdateText() {
    if (!isAlive(this)) return this;
    try {
      ensureStyle(this);
      return origUpdateText.call(this);
    } catch (e) {
      // если упало (например, во время быстрого SHUTDOWN), просто пропускаем кадр
      return this;
    }
  };

  // 3) Фабрика this.add.text — всегда передаём объект стиля, даже если сцене передали undefined
  const GOF = P.GameObjects.GameObjectFactory;
  if (GOF && !GOF.__SAFE_TEXT_PATCHED__) {
    const origFactoryText = GOF.prototype.text;
    GOF.prototype.text = function safeFactoryText(x, y, text, style) {
      // style может прийти undefined — дадим пустой объект, чтобы конструктор не споткнулся
      return origFactoryText.call(this, x, y, text, style || {});
    };
    GOF.__SAFE_TEXT_PATCHED__ = true;
  }

  T.__SAFE_PATCHED__ = true;
}

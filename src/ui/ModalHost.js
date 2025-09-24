// src/ui/ModalHost.js (v2 – DOM-safe)
// Прячет Phaser DOM-контейнер на время любых модалок.
// Эмитит события: 'ui:modal:open' и 'ui:modal:close'.

export class ModalHost {
  constructor(scene, baseDepth = 2000){
    this.s = scene;
    this.base = baseDepth;
    this.stack = [];

    // корневой контейнер модалок (канвас)
    this.root = scene.add.container(0,0)
      .setDepth(baseDepth)
      .setScrollFactor(0)
      .setVisible(false);

    const W = scene.scale.width, H = scene.scale.height;

    // единственный overlay (тёмная подложка)
    this.overlay = scene.add.rectangle(0,0,W,H,0x000000,0.6)
      .setOrigin(0,0)
      .setScrollFactor(0)
      .setInteractive()
      .setDepth(baseDepth);
    this.root.add(this.overlay);

    const swallow = (pointer, _x, _y, event) => {
      const e = event || pointer?.event;
      e?.stopImmediatePropagation?.();
      e?.stopPropagation?.();
    };
    this.overlay.on('pointerdown', swallow);

    scene.scale.on('resize', () => {
      this.overlay.setSize(scene.scale.width, scene.scale.height);
    });

    // === DOM-контейнер Phaser (куда попадают scene.add.dom элементы)
    this.domRoot =
      scene?.sys?.game?.domContainer ||
      scene?.sys?.domContainer ||
      scene?.game?.domContainer || null;

    this._domSaved = {
      display: this.domRoot?.style?.display ?? '',
      pe:      this.domRoot?.style?.pointerEvents ?? ''
    };
  }

  // Технически: скрыть/показать DOM-контейнер
  _setDomHidden(hide){
    const dc = this.domRoot; if (!dc) return;
    try{
      if (hide){
        dc.style.pointerEvents = 'none';
        dc.style.display = 'none';
      } else {
        dc.style.display = this._domSaved.display;
        dc.style.pointerEvents = this._domSaved.pe;
      }
    }catch{}
  }

  // buildFn(container, api) -> return nothing; api.close() закрывает модалку
  open(buildFn){
    const first = this.stack.length === 0;

    if (first){
      this.root.setVisible(true);
      // ВАЖНО: прячем весь DOM (чат-инпут, любые DOM-кнопки и т.п.)
      this._setDomHidden(true);
      this.s.events.emit('ui:modal:open');
    }

    // контейнер конкретной модалки
    const c = this.s.add.container(0,0);
    this.root.add(c);

    let closed = false;
    let escCb = null;

    const api = {
      close: () => {
        if (closed) return;
        closed = true;
        this.close(c);
      },
      onEsc: (fn) => { escCb = fn; }
    };

    this.stack.push(c);

    const escOnce = () => {
      if (closed) return;
      if (typeof escCb === 'function') escCb();
      else api.close();
    };
    this.s.input.keyboard?.once('keydown-ESC', escOnce);

    buildFn(c, api);
    return api;
  }

  close(container){
    const i = this.stack.indexOf(container);
    if (i >= 0) this.stack.splice(i,1);
    try { container?.destroy(); } catch {}

    if (this.stack.length === 0){
      this.root.setVisible(false);
      // возвращаем DOM
      this._setDomHidden(false);
      this.s.events.emit('ui:modal:close');
    }
  }

  destroy(){
    try { this.root?.destroy(); } catch {}
    this.stack.length = 0;
    // на всякий случай вернём DOM, если было скрыто
    this._setDomHidden(false);
  }
}

export default ModalHost;

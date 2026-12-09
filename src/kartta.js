// Pieni karttakomponentti kohteen valintaan: OpenStreetMapin tiilet, raahaus, nipistys- ja painikezoomaus,
// napautus asettaa merkin. Ei riippuvuuksia. Muunnosfunktiot ovat puhtaita ja testataan Nodessa.

export const TIILI = 256;
export const ZOOM = { min: 3, max: 18 };
export const TIILIPALVELU = {
  url: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
  nimi: '© OpenStreetMap',
  linkki: 'https://www.openstreetmap.org/copyright',
};

/** Leveys- ja pituuspiiri → Web Mercator -maailmankoordinaatit pikseleinä zoomaustasolla z. */
export function maailmaksi(lat, lon, z) {
  const n = TIILI * 2 ** z;
  const s = Math.sin((Math.max(Math.min(lat, 85.0511), -85.0511) * Math.PI) / 180);
  return { x: ((lon + 180) / 360) * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
}

/** Maailmankoordinaatit → leveys- ja pituuspiiri (pituuspiiri välille −180…180). */
export function koordinaateiksi(x, y, z) {
  const n = TIILI * 2 ** z;
  const xx = ((x % n) + n) % n;
  return {
    lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI,
    lon: (xx / n) * 360 - 180,
  };
}

const RAJA_NAPAUTUS = 8; // px: tätä pienempi liike on napautus
const RAJA_AIKA = 600; // ms

export class Kartta {
  /**
   * @param el säiliö (koko määräytyy CSS:stä)
   * @param o.lat, o.lon, o.zoom alkunäkymä
   * @param o.merkki {lat, lon} tai null
   * @param o.valitse(lat, lon) napautus kartalla
   * @param o.liikkui({lat, lon, zoom}) näkymä muuttui (raahaus tai zoomaus päättyi)
   */
  constructor(el, { lat, lon, zoom = 5, merkki = null, valitse = () => {}, liikkui = () => {} }) {
    this.el = el;
    this.z = zoom;
    const c = maailmaksi(lat, lon, zoom);
    this.cx = c.x;
    this.cy = c.y;
    this.merkki = merkki;
    this.valitse = valitse;
    this.liikkui = liikkui;
    this.tiilet = new Map();
    this.osoittimet = new Map();
    this.alku = null;
    this.nipistys = null;
    this.rulla = 0;
    el.classList.add('kartta');
    el.innerHTML = `<div class="kt-taso"></div>
      <svg class="kt-merkki" viewBox="0 0 24 34" width="28" height="40" hidden aria-hidden="true"><path d="M12 33C12 33 2 19.5 2 12a10 10 0 0 1 20 0c0 7.5-10 21-10 21z"/><circle cx="12" cy="12" r="4"/></svg>
      <div class="kt-napit"><button type="button" data-kt="1" aria-label="Lähennä">+</button><button type="button" data-kt="-1" aria-label="Loitonna">−</button></div>
      <a class="kt-attr" href="${TIILIPALVELU.linkki}" target="_blank" rel="noopener noreferrer">${TIILIPALVELU.nimi}</a>`;
    this.taso = el.querySelector('.kt-taso');
    this.pin = el.querySelector('.kt-merkki');
    for (const t of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'click']) el.addEventListener(t, this);
    el.addEventListener('wheel', this, { passive: false });
    this.ro = new ResizeObserver(() => this.piirra());
    this.ro.observe(el);
    this.piirra();
  }

  tuhoa() {
    this.ro.disconnect();
  }

  nakyma() {
    const { lat, lon } = koordinaateiksi(this.cx, this.cy, this.z);
    return { lat, lon, zoom: this.z };
  }

  asetaMerkki(lat, lon) {
    this.merkki = lat == null ? null : { lat, lon };
    this.piirra();
  }

  piirra() {
    const w = this.el.clientWidth;
    const h = this.el.clientHeight;
    if (!w || !h) return;
    const n = 2 ** this.z;
    const koko = TIILI * n;
    this.cy = koko > h ? Math.min(Math.max(this.cy, h / 2), koko - h / 2) : koko / 2;
    const x0 = this.cx - w / 2;
    const y0 = this.cy - h / 2;
    const tarvitaan = new Set();
    for (let ty = Math.max(0, Math.floor(y0 / TIILI)); ty <= Math.min(n - 1, Math.floor((y0 + h) / TIILI)); ty++) {
      for (let tx = Math.floor(x0 / TIILI); tx <= Math.floor((x0 + w) / TIILI); tx++) {
        const avain = `${this.z}/${tx}/${ty}`;
        tarvitaan.add(avain);
        let img = this.tiilet.get(avain);
        if (!img) {
          img = new Image(TIILI, TIILI);
          img.alt = '';
          img.draggable = false;
          img.className = 'kt-tiili';
          img.src = TIILIPALVELU.url(this.z, ((tx % n) + n) % n, ty);
          this.taso.appendChild(img);
          this.tiilet.set(avain, img);
        }
        img.style.transform = `translate(${Math.round(tx * TIILI - x0)}px, ${Math.round(ty * TIILI - y0)}px)`;
      }
    }
    for (const [k, img] of this.tiilet) {
      if (!tarvitaan.has(k)) {
        img.remove();
        this.tiilet.delete(k);
      }
    }
    if (this.merkki) {
      const p = maailmaksi(this.merkki.lat, this.merkki.lon, this.z);
      // Lähin kopio merkistä (pituuspiirin ympäri)
      const dx = ((((p.x - this.cx) % koko) + koko * 1.5) % koko) - koko / 2;
      this.pin.removeAttribute('hidden');
      this.pin.style.transform = `translate(${Math.round(w / 2 + dx - 14)}px, ${Math.round(p.y - y0 - 40)}px)`;
    } else {
      this.pin.setAttribute('hidden', '');
    }
  }

  /** Zoomaus dz tasoa niin, että säiliön piste (px, py) pysyy paikallaan. */
  zoomaa(dz, px = this.el.clientWidth / 2, py = this.el.clientHeight / 2) {
    const z = Math.min(Math.max(this.z + dz, ZOOM.min), ZOOM.max);
    if (z === this.z) return;
    const w = this.el.clientWidth;
    const h = this.el.clientHeight;
    const f = 2 ** (z - this.z);
    const wx = this.cx - w / 2 + px;
    const wy = this.cy - h / 2 + py;
    this.cx = wx * f - (px - w / 2);
    this.cy = wy * f - (py - h / 2);
    this.z = z;
    this.piirra();
    this.liikkui(this.nakyma());
  }

  suhteellinen(e) {
    const r = this.el.getBoundingClientRect();
    return { x: e.clientX - r.left - this.el.clientLeft, y: e.clientY - r.top - this.el.clientTop };
  }

  handleEvent(e) {
    switch (e.type) {
      case 'click': {
        const b = e.target.closest('[data-kt]');
        if (b) this.zoomaa(Number(b.dataset.kt));
        return;
      }
      case 'wheel': {
        e.preventDefault();
        this.rulla += e.deltaY;
        if (Math.abs(this.rulla) < 50) return;
        const p = this.suhteellinen(e);
        this.zoomaa(this.rulla < 0 ? 1 : -1, p.x, p.y);
        this.rulla = 0;
        return;
      }
      case 'pointerdown': {
        if (e.target.closest('button, a')) return;
        this.el.setPointerCapture?.(e.pointerId);
        const p = this.suhteellinen(e);
        this.osoittimet.set(e.pointerId, p);
        if (this.osoittimet.size === 1) this.alku = { ...p, t: Date.now(), liikkui: false };
        if (this.osoittimet.size === 2) {
          const [a, b] = [...this.osoittimet.values()];
          this.nipistys = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, keski: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, s: 1 };
          this.taso.style.transformOrigin = `${this.nipistys.keski.x}px ${this.nipistys.keski.y}px`;
          if (this.alku) this.alku.liikkui = true;
        }
        return;
      }
      case 'pointermove': {
        const edellinen = this.osoittimet.get(e.pointerId);
        if (!edellinen) return;
        const p = this.suhteellinen(e);
        this.osoittimet.set(e.pointerId, p);
        if (this.nipistys && this.osoittimet.size >= 2) {
          const [a, b] = [...this.osoittimet.values()];
          this.nipistys.s = Math.hypot(a.x - b.x, a.y - b.y) / this.nipistys.d;
          this.taso.style.transform = `scale(${this.nipistys.s})`;
          return;
        }
        if (this.nipistys) return;
        this.cx -= p.x - edellinen.x;
        this.cy -= p.y - edellinen.y;
        if (this.alku && Math.hypot(p.x - this.alku.x, p.y - this.alku.y) > RAJA_NAPAUTUS) this.alku.liikkui = true;
        this.piirra();
        return;
      }
      case 'pointerup':
      case 'pointercancel': {
        if (!this.osoittimet.has(e.pointerId)) return;
        this.osoittimet.delete(e.pointerId);
        if (this.nipistys) {
          if (this.osoittimet.size < 2) {
            const { s, keski } = this.nipistys;
            this.taso.style.transform = '';
            this.nipistys = null;
            const dz = Math.round(Math.log2(s));
            if (dz) this.zoomaa(dz, keski.x, keski.y);
          }
          if (this.osoittimet.size === 0) this.alku = null;
          return;
        }
        if (this.osoittimet.size > 0) return;
        const a = this.alku;
        this.alku = null;
        if (!a) return;
        if (a.liikkui) return this.liikkui(this.nakyma());
        if (e.type === 'pointerup' && Date.now() - a.t < RAJA_AIKA) {
          const p = this.suhteellinen(e);
          const { lat, lon } = koordinaateiksi(this.cx - this.el.clientWidth / 2 + p.x, this.cy - this.el.clientHeight / 2 + p.y, this.z);
          this.asetaMerkki(lat, lon);
          this.valitse(lat, lon);
        }
        return;
      }
      default:
    }
  }
}

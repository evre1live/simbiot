// Interface: HUD (health and evolution bars), target card, toasts, banners, codex, map, pause and death screens.
import { SPECIES, BY_ID, MAX_LEVEL, xpNeed } from './species.js';
import { SLOTS, SLOT_NAMES } from './symbiote.js';
import { BIOME_NAMES, REGIONS, WORLD_SIZE, WORLD_HALF, paintMap, VOLCANO } from './world.js';

const $ = (id) => document.getElementById(id);
const SEA_NAMES = ['Тёплое море', 'Холодное море', 'Древнее море'];
export const habitat = (sp) => (sp.sea != null ? (sp.anySea ? 'Открытое море' : SEA_NAMES[sp.sea]) : sp.fresh ? 'Реки, ' + BIOME_NAMES[sp.biome].toLowerCase() : BIOME_NAMES[sp.biome] + (sp.shore ? ', у воды' : ''));
export const ability = (sp) => (sp.env === 'air' ? 'Летает' : sp.env === 'water' ? 'Живёт в воде' : sp.env === 'amph' ? 'Суша и вода' : 'Суша');
export const fmtDist = (d) => (d < 10 ? d.toFixed(1).replace('.', ',') : String(Math.round(d))) + ' м';
const fmtLen = (m) => (m < 1 ? Math.round(m * 100) + ' см' : m.toFixed(1).replace('.', ',') + ' м');
const KEYS = [['W A S D', 'движение'], ['Мышь', 'обзор, колесо — приближение'], ['Shift', 'ускорение'], ['Space', 'прыжок; в воздухе ещё раз — взлёт на крыльях; всплытие'], ['C', 'снижение, погружение'], ['E', 'поглотить животное'], ['Q', 'чутьё: животные вокруг и расстояние до них'], ['R', 'подать голос'], ['Tab', 'геном: черты симбиота и виды'], ['M', 'карта мира'], ['H', 'скрыть или показать подсказки'], ['Esc', 'пауза']];
const DIRS = [['С', 0], ['СВ', 45], ['В', 90], ['ЮВ', 135], ['Ю', 180], ['ЮЗ', 225], ['З', 270], ['СЗ', 315]];

export class UI {
  constructor(h) {
    this.h = h; this.c = {}; this.toastT = 0; this.bannerT = 0; this.mapReady = false; this.open = null;
    this.dirs = DIRS.map(([t, a]) => { const s = document.createElement('span'); s.textContent = t; if (!a) s.className = 'n'; $('compass').appendChild(s); return { s, a }; });
    this.mk = []; for (let i = 0; i < 36; i++) { const d = document.createElement('div'); d.className = 'mk'; d.hidden = true; d.appendChild(document.createElement('i')); $('markers').appendChild(d); this.mk.push(d); }
    $('hints').innerHTML = KEYS.filter((k, i) => i !== 1 && i !== 7).map(([k, t]) => `<span>${k.split(' ').map((x) => `<kbd>${x}</kbd>`).join(' ')}</span><span>${t}</span>`).join('');
    $('keys').innerHTML = KEYS.map(([k, t]) => `<span>${k.split(' ').map((x) => `<kbd>${x}</kbd>`).join(' ')}</span><span>${t}</span>`).join('');
    $('btnStart').onclick = () => h.start(false); $('btnNew').onclick = () => h.start(true);
    $('btnResume').onclick = () => h.resume(); $('btnRestart').onclick = () => h.restart(); $('btnAgain').onclick = () => h.restart();
    for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => h.resume();
    $('selQ').onchange = (e) => h.setQuality(e.target.value, false); $('selQ2').onchange = (e) => h.setQuality(e.target.value, true);
    $('rngV').oninput = (e) => h.setVolume(e.target.value / 100); $('rngS').oninput = (e) => h.setSens(e.target.value / 100);
    $('grid').onclick = (e) => { const b = e.target.closest('button.card'); if (b) h.trait(b.dataset.id); };
  }
  w(id, v) { if (this.c[id] !== v) { this.c[id] = v; $(id).textContent = v; } }
  st(id, prop, v) { const k = id + prop; if (this.c[k] !== v) { this.c[k] = v; $(id).style[prop] = v; } }

  loading(p, text) { $('loadbar').firstElementChild.style.width = Math.round(p * 100) + '%'; if (text) $('loadtxt').textContent = text; }
  ready(canContinue, quality) { $('load').hidden = true; const b = $('btnStart'); b.disabled = false; b.textContent = canContinue ? 'Продолжить' : 'Начать игру'; $('btnNew').hidden = !canContinue; $('selQ').value = quality; $('selQ2').value = quality; }
  settings(vol, sens) { $('rngV').value = Math.round(vol * 100); $('rngS').value = Math.round(sens * 100); }
  show(name) { for (const n of ['title', 'codex', 'map', 'pause', 'death']) $(n).hidden = n !== name; this.open = name; $('hud').hidden = name === 'title'; }

  toast(text) { const t = $('toast'); t.textContent = text; t.classList.add('on'); this.toastT = 2.6; }
  banner(title, sub, bad, dur) { const b = $('banner'); $('bnT').textContent = title; $('bnS').textContent = sub || ''; b.classList.toggle('bad', !!bad); b.classList.add('on'); this.bannerT = dur || 3.2; }

  update(dt, p, info) {
    if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) $('toast').classList.remove('on'); }
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) $('banner').classList.remove('on'); }
    this.w('lvlN', String(p.level)); let nt = 0; for (const s of SLOTS) if (p.active[s]) nt++;
    this.w('fS', 'длина ' + fmtLen(p.len) + (nt ? ' · черт: ' + nt : ' · без мутаций'));
    this.st('hpFill', 'width', Math.max(0, p.hp / p.maxHp * 100).toFixed(1) + '%'); this.w('hpV', Math.ceil(p.hp) + '/' + p.maxHp);
    const need = xpNeed(p.level), max = p.level >= MAX_LEVEL;
    this.st('xpFill', 'width', (max ? 100 : p.xp / need * 100).toFixed(1) + '%'); this.w('xpV', max ? 'максимум' : p.xp + '/' + need);
    const low = p.hp / p.maxHp < 0.3; if (this.c.low !== low) { this.c.low = low; $('vital').classList.toggle('low', low); }
    this.st('stam', 'opacity', p.stamina < 99 ? '1' : '0'); $('stam').firstElementChild.style.width = p.stamina.toFixed(0) + '%';
    this.w('stForms', p.genome.length + '/30'); this.w('stTime', info.clock);
    if (this.c.reg !== info.region) { this.c.reg = info.region; $('region').innerHTML = info.region + '<small>' + info.biome + '</small>'; }
    for (const d of this.dirs) { let df = d.a - info.bearing; while (df > 180) df -= 360; while (df < -180) df += 360; const vis = Math.abs(df) < 85; d.s.style.display = vis ? '' : 'none'; if (vis) d.s.style.left = (150 + df * 1.9).toFixed(0) + 'px'; }
    // abilities
    const wing = p.traitOf('wings'), fly = wing ? wing.trait.name : 'нужны крылья', dive = p.st.canDive ? 'доступно' : 'нужен водный вид';
    if (this.c.q2 !== fly) { this.c.q2 = fly; $('q2').lastElementChild.textContent = fly; $('q2').classList.toggle('off', !wing); }
    if (this.c.q3 !== dive) { this.c.q3 = dive; $('q3').lastElementChild.textContent = dive; $('q3').classList.toggle('off', !p.st.canDive); }
    const fo = p.mode === 'fly', so = p.submerged; if (this.c.q2o !== fo) { this.c.q2o = fo; $('q2').classList.toggle('on', fo); } if (this.c.q3o !== so) { this.c.q3o = so; $('q3').classList.toggle('on', so); }
    // target card
    const a = p.target, tc = $('tcard');
    if (a && !p.busy && !p.dead) {
      const sp = a.sp, c = p.compat(sp), have = p.genome.includes(sp.id), key = sp.id + c + p.targetInRange + p.level + have;
      if (this.c.tkey !== key) {
        this.c.tkey = key; tc.hidden = false;
        $('tName').textContent = sp.name; $('tInfo').textContent = 'Уровень ' + sp.level + ' · ' + habitat(sp) + (sp.diet === 'pred' ? ' · хищник' : sp.diet === 'terr' ? ' · защищает территорию' : '');
        const ch = $('tChip'); ch.className = 'chip ' + (c >= 1 ? 'safe' : c > 0 ? 'risk' : 'bad');
        ch.textContent = c >= 1 ? 'Безопасно · +' + Math.round(sp.xp * p.mods.xp) + ' эволюции' : c > 0 ? 'Риск отторжения 50% · +' + Math.round(sp.xp * 1.5 * p.mods.xp) : 'Отторжение: нужен уровень эволюции ' + (sp.level - 1);
        $('tTrait').textContent = (have ? 'Черта уже в геноме: ' : 'Мутация: ') + sp.trait.name + ' (' + SLOT_NAMES[sp.trait.slot].toLowerCase() + ')';
        $('tact').innerHTML = p.targetInRange ? '<kbd>E</kbd> Поглотить' : 'Подойдите ближе, чтобы поглотить';
      }
      this.w('tDist', fmtDist(p.targetDist));
    } else if (this.c.tkey !== null) { this.c.tkey = null; tc.hidden = true; }
  }

  markers(list) {
    for (let i = 0; i < this.mk.length; i++) {
      const d = this.mk[i], m = list[i];
      if (!m) { if (!d.hidden) d.hidden = true; continue; }
      d.hidden = false; d.style.left = m.x + 'px'; d.style.top = m.y + 'px'; d.className = 'mk ' + m.k; d.firstChild.innerHTML = m.t + '<b>' + m.d + '</b>';
    }
  }

  codex(p, seen) {
    // active traits by body part
    $('slots').innerHTML = SLOTS.map((s) => { const sp = p.traitOf(s); return `<div class="slot ${sp ? 'on' : ''}"><span class="lv">${SLOT_NAMES[s].toUpperCase()}</span><b>${sp ? sp.trait.name : '—'}</b><small>${sp ? 'от вида: ' + sp.name.toLowerCase() : 'нет мутации'}</small></div>`; }).join('');
    const cards = [];
    for (const sp of SPECIES.slice().sort((a, b) => a.level - b.level)) {
      const have = p.genome.includes(sp.id), known = have || seen[sp.id], c = p.compat(sp), on = p.active[sp.trait.slot] === sp.id;
      const stc = c >= 1 ? 'safe' : c > 0 ? 'risk' : 'bad', stt = on ? 'Черта активна · нажмите, чтобы убрать' : have ? 'В геноме · нажмите, чтобы включить' : c >= 1 ? 'Можно поглотить' : c > 0 ? 'Риск отторжения 50%' : 'Отторжение до уровня ' + (sp.level - 1);
      const inner = `<span class="lv">УРОВЕНЬ ${sp.level} · ${SLOT_NAMES[sp.trait.slot].toUpperCase()}</span><h4>${known ? sp.name : '? ? ?'}</h4><p>${habitat(sp)}</p>${known ? `<span class="ab">${sp.trait.name}</span><p>${sp.trait.text}</p>` : '<p>Черта неизвестна: найдите этот вид.</p>'}<span class="st ${have ? 'safe' : stc}">${stt}</span>`;
      cards.push(have ? `<button class="card have ${on ? 'cur' : ''}" data-id="${sp.id}">${inner}</button>` : `<div class="card ${known ? '' : 'unk'}">${inner}</div>`);
    }
    $('grid').innerHTML = cards.join('');
    $('cxSub').textContent = `Видов в геноме: ${p.genome.length} из 30. Симбиот не превращается в животное, а перенимает его черту: по одной на каждую часть тела. Уровень эволюции ${p.level}: безопасно поглощать виды до уровня ${p.level}, уровень ${Math.min(12, p.level + 1)} — с риском.`;
    this.show('codex'); $('hud').hidden = false;
  }

  map(p) {
    const cv = $('mapCv'), wrap = $('mapWrap');
    if (!this.mapReady) {
      const ctx = cv.getContext('2d'), img = ctx.createImageData(384, 384); paintMap(img.data, 384); ctx.putImageData(img, 0, 0); this.mapReady = true;
      const lab = (x, z, t) => { const s = document.createElement('span'); s.textContent = t; s.style.left = ((x + WORLD_HALF) / WORLD_SIZE * 100) + '%'; s.style.top = ((z + WORLD_HALF) / WORLD_SIZE * 100) + '%'; wrap.appendChild(s); };
      for (const r of REGIONS) lab(r[0], r[1], r[3]);
      lab(VOLCANO.x, VOLCANO.z - 260, '▲ Вулкан'); lab(0, -4650, 'Холодное море'); lab(-4300, 2400, 'Тёплое море'); lab(3900, 3900, 'Древнее море');
    }
    const me = $('mapMe'); me.style.left = ((p.pos.x + WORLD_HALF) / WORLD_SIZE * 100) + '%'; me.style.top = ((p.pos.z + WORLD_HALF) / WORLD_SIZE * 100) + '%';
    this.show('map'); $('hud').hidden = false;
  }

  death(reason, sp, p, bestLevel) {
    $('dT').textContent = reason === 'reject' ? 'Отторжение' : 'Симбиот погиб';
    $('dS').textContent = reason === 'reject'
      ? `${sp.name} (уровень ${sp.level}) оказался слишком крупным для симбиота с уровнем эволюции ${p.level}. Чужой организм отторг вас. Эволюция начинается заново, но геном помнит всех, кого вы встречали.`
      : `${sp ? sp.name : 'Хищник'} оказался сильнее. Эволюция начинается заново, но геном помнит всех, кого вы встречали.`;
    const m = Math.floor(p.time / 60);
    $('dStats').innerHTML = `<div><b class="num">${p.level}</b>уровень эволюции</div><div><b class="num">${p.eaten}</b>поглощено животных</div><div><b class="num">${p.genome.length}</b>видов в геноме</div><div><b class="num">${m} мин</b>время жизни</div><div><b class="num">${bestLevel}</b>лучший уровень</div>`;
    this.show('death'); $('hud').hidden = true;
  }
}

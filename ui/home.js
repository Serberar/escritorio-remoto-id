'use strict';
const UPDATE = { downloading: (v) => `descargando la versión ${v}`, ready: (v) => `se actualizará a la ${v} cuando no haya sesiones` };
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
let st = null, loaded = false, drawn = '';

const EVENTS = {
  session_start: 'Conexión recibida', session_end: 'Conexión terminada', rejected: 'Conexión rechazada', bad_password: 'Contraseña incorrecta',
  handshake_failed: 'Conexión no completada', config_recovered: 'Configuración recuperada', secret_lost: 'Claves que Windows no pudo abrir', panel_lost: 'Sesión cortada: falló la captura de pantalla', outgoing: 'Te conectaste a', file_in: 'Archivo recibido', file_out: 'Archivo enviado', not_allowed: 'Rechazado: equipo no autorizado', bad_otp: 'Código de doble factor incorrecto', totp_on: 'Doble factor activado', totp_off: 'Doble factor quitado', password_set: 'Contraseña puesta', rec_start: 'Empezó a grabar la sesión', rec_end: 'Dejó de grabar la sesión', power: 'Orden al equipo',
};
function detail(a) {
  return [a.name && a.event.startsWith('file') ? a.name : a.name && `${a.name} (${fmt(a.peer || '')})`, a.ip?.replace('::ffff:', ''), a.internet && 'por internet',
    a.method && (a.method === 'password' ? 'con contraseña' : 'con aprobación'), a.seconds != null && `${Math.floor(a.seconds / 60)} min ${a.seconds % 60} s`, a.msg].filter(Boolean).join(' · ');
}
// ---------------------------------------------------------------- quién se conecta a este equipo
// Arriba de todo, en cualquier pestaña: peticiones para aceptar o rechazar y sesiones en curso.
const cards = new Map();
const PERMS = { control: 'Ratón y teclado', clipboard: 'Portapapeles', files: 'Archivos' };
function permBoxes(perms, onChange) {
  return el('div', { className: 'perms' }, ...Object.entries(PERMS).map(([k, label]) => {
    const i = el('input', { type: 'checkbox', checked: !!perms[k], onchange: () => onChange(k, i.checked) });
    i.dataset.perm = k;
    return el('label', { className: 'chk' }, i, ' ' + label);
  }));
}
function askCard(s) {
  const perms = { control: true, clipboard: true, files: true };
  return el('section', { className: 'card session ask' },
    el('h2', { textContent: `${s.name} quiere conectarse a este equipo` }),
    el('p', { className: 'muted', textContent: `ID ${fmt(s.id)} · ${s.internet ? 'por internet · ' : ''}${(s.ip || '').replace('::ffff:', '')}. Acepta solo si lo esperabas: el nombre lo elige quien llama, el ID no se puede imitar.` }),
    permBoxes(perms, (k, v) => { perms[k] = v; }),
    el('div', { className: 'row' },
      el('button', { className: 'primary', id: 'accept', textContent: 'Aceptar', onclick: () => api.send('home:decide', s.sid, perms) }),
      el('button', { className: 'danger', textContent: 'Rechazar', onclick: () => api.send('home:decide', s.sid, null) })));
}
function activeCard(s) {
  const log = el('div', { className: 'log' });
  const input = el('input', { placeholder: 'Escribe un mensaje', maxLength: 2000 });
  const say = (who, text) => { log.hidden = false; log.append(el('p', {}, el('b', { textContent: who + ': ' }), text)); log.scrollTop = log.scrollHeight; };
  log.hidden = true;
  const form = el('form', { className: 'row', onsubmit: (e) => { e.preventDefault(); if (!input.value.trim()) return; api.send('home:say', s.sid, input.value); say('Tú', input.value); input.value = ''; } },
    input, el('button', { textContent: 'Enviar' }));
  const node = el('section', { className: 'card session live' },
    el('div', { className: 'head' },
      el('div', {}, el('h2', { textContent: `${s.name} está conectado a este equipo` }),
        el('p', { className: 'muted', textContent: `Desde las ${new Date(s.since).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })} · ID ${fmt(s.id)}${s.internet ? ' · por internet' : ''}` }),
        el('p', { className: 'recflag err', textContent: 'Está grabando esta sesión en vídeo.', hidden: !s.rec })),
      el('div', { className: 'row' },
        el('button', { textContent: 'Enviar archivo', onclick: () => api.send('home:sendfile', s.sid) }),
        el('button', { className: 'danger', textContent: 'Desconectar', onclick: () => api.send('home:end', s.sid) }))),
    permBoxes(s.perms, (k, v) => api.send('home:perm', s.sid, k, v)), log, form);
  return { node, say };
}
function renderSessions(list = []) {
  const keep = new Set(list.map((s) => s.sid));
  for (const [sid, c] of cards) if (!keep.has(sid)) { c.el.remove(); cards.delete(sid); }
  for (const s of list) {
    const c = cards.get(s.sid);
    if (c && c.active === s.active) {
      if (s.active) for (const i of c.el.querySelectorAll('[data-perm]')) i.checked = s.perms[i.dataset.perm];
      if (s.active) c.el.querySelector('.recflag').hidden = !s.rec;
      continue;
    }
    c?.el.remove();
    const a = s.active ? activeCard(s) : { node: askCard(s) };
    cards.set(s.sid, { el: a.node, active: s.active, say: a.say, name: s.name });
    $('sessions').append(a.node);
    a.node.scrollIntoView({ block: 'start' }); // una petición o sesión nueva siempre a la vista
  }
}
api.on('home:chat', ({ sid, text }) => { const c = cards.get(sid); c?.say?.(c.name, text); });
api.on('home:file', ({ sid, ...u }) => {
  const c = cards.get(sid);
  if (u.state === 'done') c?.say?.(u.dir === 'in' ? 'Recibido' : 'Enviado', u.name);
  if (u.state === 'failed' || u.state === 'rejected') c?.say?.('No se completó', u.name);
});

function render(s) {
  st = s;
  renderSessions(s.sessions);
  applyTheme(s.settings.theme);
  applyBrand(s.brand);
  $('myid').textContent = fmt(s.id);
  $('myname').textContent = s.name || s.settings.name;
  $('myip').textContent = s.ips.join(', ') || 'sin red';
  $('state').textContent = s.listening ? 'Listo para recibir conexiones' : 'No recibe conexiones';
  $('state').className = s.listening ? 'ok' : 'off';
  $('net').textContent = { online: 'Accesible por internet', starting: 'Conectando a internet...', offline: 'Sin conexión por internet', off: 'Solo red local' }[s.internet] || '';
  $('net').className = s.internet === 'online' ? 'ok' : s.internet === 'starting' ? 'wait' : 'off';
  $('problem').hidden = !s.problem;
  $('problem').textContent = s.problem || '';
  const q = $('filter').value.trim().toLowerCase();
  if (!s.settings) return;
  const list = s.peers.filter((p) => !q || p.name.toLowerCase().includes(q) || p.id.includes(q.replace(/\s/g, '')) || p.host?.includes(q));
  // Solo se redibuja si cambia algo: si no, un clic puede perderse a medias.
  const sig = JSON.stringify(list);
  if (sig !== drawn) $('peers').replaceChildren(...list.map((p) => el('li', { className: 'peer' },
    el('span', { className: 'dot ' + (p.online ? 'on' : ''), title: p.online ? 'En línea' : 'No visible en esta red: se intentará por internet' }),
    el('div', { className: 'who' }, el('b', { textContent: p.name }), el('small', { textContent: `${[fmt(p.id), p.host].filter(Boolean).join(' · ')}${p.skew ? ' · tiene mal la fecha u hora' : ''}` })),
    ...(p.saved && !p.online && p.wake ? [el('button', { className: 'ghost', textContent: 'Encender', title: 'Wake-on-LAN: enciende el equipo si está en esta red y lo permite', onclick: async () => { $('cerr').textContent = (await api.invoke('home:wake', p.id)) || 'Señal de encendido enviada a ' + p.name + '. Puede tardar un minuto en aparecer.'; } })] : []),
    ...(p.saved ? [el('button', { className: 'ghost', textContent: 'Renombrar', onclick: () => rename(p) }), el('button', { className: 'ghost', textContent: 'Quitar', onclick: () => api.invoke('home:forget', p.id) })] : []),
    el('button', { className: 'primary', textContent: 'Conectar', onclick: () => connect(p.id) }))));
  drawn = sig;
  $('nopeers').hidden = !!list.length;
  $('audit').replaceChildren(...s.audit.map((a) => el('tr', {}, el('td', { textContent: new Date(a.at).toLocaleString('es') }), el('td', { textContent: EVENTS[a.event] || a.event }), el('td', { textContent: detail(a) }))));
  // Seguridad: sin ser administrador (instalado), se ve pero no se cambia.
  $('notadmin').hidden = s.canAdmin !== false;
  for (const id of ['s-allowIncoming', 's-internet', 's-allowApproval', 'u-control', 'u-clipboard', 'u-files', 's-allow', 'pw1', 'pw2', 'totpon', 'totpoff']) $(id).disabled = s.canAdmin === false;
  for (const b of document.querySelectorAll('#pwform .row button')) b.disabled = s.canAdmin === false;
  $('totpstate').textContent = s.settings.totp ? 'Activado: para entrar con la contraseña hace falta además el código de la app.' : 'Sin activar. Con él, la contraseña sola no basta para entrar.';
  $('totpon').hidden = !!s.settings.totp || !$('totpsetup').hidden;
  $('totpoff').hidden = !s.settings.totp;
  $('haspw').textContent = s.hasPassword ? 'Hay una contraseña configurada.' : 'Sin contraseña: solo se entra si alguien acepta en pantalla.';
  $('delpw').hidden = !s.hasPassword;
  // Actualizaciones: estado de la automática y botones para buscar y aplicar al momento.
  const up = s.update;
  $('updcheck').disabled = !up || up.state === 'checking' || up.state === 'downloading';
  $('updapply').hidden = up?.state !== 'ready';
  if (!updMsg) $('updstate').textContent = !up ? `Versión ${s.version}. Esta copia no se actualiza sola.`
    : { checking: 'Buscando...', downloading: `Descargando la versión ${up.version}...`, ready: `La versión ${up.version} está lista para instalar.`, error: `Versión ${s.version}. La última búsqueda falló; prueba otra vez.` }[up.state] || `Versión ${s.version}. Se busca sola cada 6 horas.`;
  $('ver').textContent = `${s.brand.appName} ${s.version} · puerto ${s.port}` + (UPDATE[s.update?.state] ? ' · ' + UPDATE[s.update.state](s.update.version) : '');
  $('by').textContent = 'Creado por ' + s.brand.company;
  if (!loaded) {
    loaded = true;
    $('s-name').value = s.settings.name;
    $('s-allow').value = (s.settings.allow || []).map(fmt).join('\n');
    $('s-name').placeholder = s.mode === 'service' ? 'Automático: ' + s.name : '';
    $('s-theme').value = s.settings.theme || 'system';
    for (const k of ['allowIncoming', 'internet', 'allowApproval', 'autostart', 'recording']) $('s-' + k).checked = !!s.settings[k];
    // Instalado, el servicio arranca con Windows siempre: la casilla no aplica.
    $('s-autostart').closest('label').hidden = s.mode === 'service';
    for (const k of ['control', 'clipboard', 'files']) $('u-' + k).checked = s.settings.unattended[k];
  }
}
async function connect(t) { $('cerr').textContent = (await api.invoke('home:connect', t)) || ''; }
let renaming = null;
function rename(p) { renaming = p; $('r-name').value = p.name; $('dlg').showModal(); }
$('dlg').onclose = () => { if ($('dlg').returnValue === 'ok') api.invoke('home:alias', renaming.id, $('r-name').value); };

$('cform').onsubmit = (e) => { e.preventDefault(); connect($('target').value); };
$('filter').oninput = () => render(st);
$('pwform').onsubmit = async (e) => {
  e.preventDefault();
  const err = $('pw1').value !== $('pw2').value ? 'Las contraseñas no coinciden.' : await api.invoke('home:password', $('pw1').value);
  $('pwerr').textContent = err || 'Contraseña guardada.';
  if (!err) $('pw1').value = $('pw2').value = '';
};
$('totpon').onclick = async () => {
  const r = await api.invoke('home:totp-setup');
  if (r.error) { $('totperr').textContent = r.error; return; }
  $('totpsecret').textContent = r.secret;
  $('totpsetup').hidden = false; $('totpon').hidden = true; $('totperr').textContent = '';
  $('totpcode').value = ''; $('totpcode').focus();
};
$('totpcancel').onclick = () => { $('totpsetup').hidden = true; $('totpon').hidden = false; };
$('totpok').onclick = async () => {
  const err = await api.invoke('home:totp-confirm', $('totpcode').value);
  $('totperr').textContent = err || 'Doble factor activado.';
  if (!err) { $('totpsetup').hidden = true; $('totpsecret').textContent = ''; }
};
$('totpoff').onclick = async () => { $('totperr').textContent = (await api.invoke('home:totp-disable')) || 'Doble factor quitado.'; };
let updMsg = false; // un mensaje de la última pulsación manda sobre el estado, hasta que cambie
$('updcheck').onclick = async () => {
  updMsg = true;
  $('updstate').textContent = 'Buscando...';
  $('updcheck').disabled = true;
  const r = await api.invoke('home:update-check');
  $('updcheck').disabled = false;
  $('updstate').textContent = r.error || (r.has ? `La versión ${r.version} está lista para instalar.` : `Tienes la última versión (${r.current}).`);
  $('updapply').hidden = !r.has;
  setTimeout(() => { updMsg = false; }, 15000);
};
$('updapply').onclick = async () => {
  const busy = (st?.sessions || []).some((x) => x.active);
  if (busy && !confirm('Hay sesiones abiertas: actualizar ahora las cortará. ¿Seguir?')) return;
  updMsg = true;
  $('updapply').disabled = true;
  const err = await api.invoke('home:update-apply');
  $('updstate').textContent = err || 'Actualizando... El programa se cerrará y volverá a abrirse solo en unos segundos.';
  $('updapply').disabled = false;
};
$('export').onclick = () => api.invoke('home:export');
$('delpw').onclick = () => api.invoke('home:password', null);
$('folder').onclick = () => api.invoke('home:folder');
$('openlog').onclick = () => api.invoke('home:log');
$('setform').onsubmit = async (e) => {
  e.preventDefault();
  const g = (id) => $(id).checked;
  const msg = await api.invoke('home:settings', { allow: $('s-allow').value.split(/[\n,;]+/), name: $('s-name').value, allowIncoming: g('s-allowIncoming'), internet: g('s-internet'), allowApproval: g('s-allowApproval'), autostart: g('s-autostart'), recording: g('s-recording'), unattended: { control: g('u-control'), clipboard: g('u-clipboard'), files: g('u-files') } });
  $('setok').textContent = msg || 'Guardado.';
  setTimeout(() => { $('setok').textContent = ''; }, 2500);
};
$('s-theme').onchange = () => { applyTheme($('s-theme').value); api.invoke('home:theme', $('s-theme').value); }; // se aplica al momento, sin Guardar
$('rename').onclick = () => { document.querySelector('nav [data-tab="t-set"]').click(); $('s-name').focus(); $('s-name').select(); };
for (const b of document.querySelectorAll('nav button')) b.onclick = () => {
  for (const x of document.querySelectorAll('nav button')) x.setAttribute('aria-current', x === b);
  for (const p of document.querySelectorAll('.tab')) p.hidden = p.id !== b.dataset.tab;
};
// La interfaz no llega al servicio (arrancando, o se está actualizando): se dice y se reintenta solo.
api.on('home:offline', () => { $('problem').hidden = false; $('problem').textContent = 'Conectando con el servicio del programa...'; });
api.on('home:state', render);
api.invoke('home:state').then(render);

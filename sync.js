(() => {
  const DEFAULT_ROOM = 'nhom7-hk261';
  const TOPIC_PREFIX = 'razzia-cloud-slide-sync-251783-';
  const NTFY_BASE = 'https://ntfy.sh';

  function sanitizeRoom(raw) {
    const clean = String(raw || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32);
    return clean || DEFAULT_ROOM;
  }

  function createSlideSync({ totalSlides = 19, onSlide, onStatus }) {
    const params = new URLSearchParams(location.search);
    const room = sanitizeRoom(params.get('room'));
    let enabled = params.get('sync') !== '0';
    const rawRole = params.get('role') || (params.get('mode') === 'view' ? 'presenter' : '');
    let role = rawRole === 'presenter' ? 'presenter' : 'member';

    const topic = TOPIC_PREFIX + room;
    const clientId = 'c_' + Math.random().toString(36).slice(2, 10);
    const seenIds = new Set();
    let es = null;
    let bc = null;
    let postTimer = null;
    let lastSentSlide = null;
    let status = 'off';

    function setStatus(next) {
      status = next;
      onStatus?.({ status, enabled, role, room, topic });
    }

    function applyIncoming(slide, sender, msgId) {
      if (msgId) {
        if (seenIds.has(msgId)) return;
        seenIds.add(msgId);
        if (seenIds.size > 500) {
          const first = seenIds.values().next().value;
          seenIds.delete(first);
        }
      }
      if (sender && sender === clientId) return;
      const n = Number(slide);
      if (!Number.isFinite(n) || n < 1 || n > totalSlides) return;
      onSlide?.(n);
    }

    function connect() {
      disconnect();
      if (!enabled) {
        setStatus('off');
        return;
      }

      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel(topic);
        bc.onmessage = (ev) => {
          const d = ev.data;
          if (d && d.type === 'slide') applyIncoming(d.slide, d.sender, d.id);
        };
      }

      if (typeof EventSource === 'undefined' || location.protocol === 'file:') {
        setStatus(bc ? 'local' : 'off');
        return;
      }

      setStatus('connecting');
      const url = `${NTFY_BASE}/${encodeURIComponent(topic)}/sse?since=12h`;
      es = new EventSource(url);

      es.addEventListener('open', () => {
        setStatus('live');
      });

      es.addEventListener('message', (ev) => {
        try {
          const wrapper = JSON.parse(ev.data);
          if (wrapper.event !== 'message' || !wrapper.message) return;
          const payload = JSON.parse(wrapper.message);
          if (payload && payload.type === 'slide') {
            applyIncoming(payload.slide, payload.sender, wrapper.id);
          }
        } catch {}
      });

      es.addEventListener('error', () => {
        if (!enabled) return;
        setStatus('connecting');
      });
    }

    function disconnect() {
      if (postTimer) {
        clearTimeout(postTimer);
        postTimer = null;
      }
      if (es) {
        es.close();
        es = null;
      }
      if (bc) {
        bc.close();
        bc = null;
      }
    }

    function publish(slide, force = false) {
      if (!enabled) return;
      const n = Math.max(1, Math.min(totalSlides, Number(slide) || 1));
      if (!force && n === lastSentSlide) return;
      lastSentSlide = n;

      const localId = `${clientId}-${Date.now()}-${n}`;
      const payload = { type: 'slide', slide: n, sender: clientId, ts: Date.now() };

      if (bc) {
        try {
          bc.postMessage({ ...payload, id: localId });
        } catch {}
      }

      if (location.protocol === 'file:') return;

      if (postTimer) clearTimeout(postTimer);
      postTimer = setTimeout(() => {
        postTimer = null;
        fetch(`${NTFY_BASE}/${encodeURIComponent(topic)}`, {
          method: 'POST',
          body: JSON.stringify(payload),
          keepalive: true,
        }).catch(() => {});
      }, 120);
    }

    function setEnabled(next) {
      enabled = Boolean(next);
      if (enabled) connect();
      else {
        disconnect();
        setStatus('off');
      }
    }

    function setRole(next) {
      role = next === 'presenter' ? 'presenter' : 'member';
      onStatus?.({ status, enabled, role, room, topic });
    }

    function buildUrl(targetPage, targetRole, targetRoom = room) {
      const u = new URL(targetPage, location.href);
      u.search = '';
      u.hash = '';
      const r = sanitizeRoom(targetRoom);
      if (r !== DEFAULT_ROOM) u.searchParams.set('room', r);
      if (targetRole === 'presenter') u.searchParams.set('role', 'presenter');
      else if (targetRole === 'member') u.searchParams.set('role', 'member');
      return u.toString();
    }

    connect();

    return {
      get room() { return room; },
      get role() { return role; },
      get enabled() { return enabled; },
      get status() { return status; },
      publish,
      setEnabled,
      setRole,
      buildUrl,
      reconnect: connect,
    };
  }

  window.createSlideSync = createSlideSync;
})();

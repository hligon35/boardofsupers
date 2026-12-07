(() => {
  const page = document.body.dataset.page;
  if (page === 'login') return;
  const $ = id => document.getElementById(id);
  let controller, query = '', currentPage = 1, currentCount = 0;
  const number = value => Number(value || 0).toLocaleString();
  const dateLabel = value => new Date(value).toLocaleDateString(undefined, { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' });
  const setText = (id, value) => { $(id).textContent = value; };
  function closeMenu() {
    document.body.classList.remove('menu-open');
    $('scrim').hidden = true;
    $('menu-toggle').setAttribute('aria-expanded', 'false');
    $('menu-toggle').setAttribute('aria-label', 'Open navigation');
  }
  $('menu-toggle').addEventListener('click', () => {
    const open = !document.body.classList.contains('menu-open');
    document.body.classList.toggle('menu-open', open);
    $('scrim').hidden = !open;
    $('menu-toggle').setAttribute('aria-expanded', String(open));
    $('menu-toggle').setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
    if (open) $('sidebar').querySelector('a').focus();
  });
  $('scrim').addEventListener('click', () => { closeMenu(); $('menu-toggle').focus(); });
  $('collapse-toggle').addEventListener('click', () => {
    const collapsed = document.body.classList.toggle('collapsed');
    $('collapse-toggle').setAttribute('aria-expanded', String(!collapsed));
    $('collapse-toggle').setAttribute('aria-label', collapsed ? 'Expand navigation' : 'Collapse navigation');
    try { localStorage.setItem('campaign-admin-collapsed', String(collapsed)); } catch { /* Navigation still works without storage. */ }
  });
  try { if (localStorage.getItem('campaign-admin-collapsed') === 'true') $('collapse-toggle').click(); } catch { /* Storage is optional. */ }
  const mobile = window.matchMedia('(max-width: 900px)');
  mobile.addEventListener('change', closeMenu);
  const accountToggle = $('account-toggle');
  const closeAccount = () => { $('account-menu').hidden = true; accountToggle.setAttribute('aria-expanded', 'false'); };
  accountToggle.addEventListener('click', () => {
    const open = $('account-menu').hidden;
    $('account-menu').hidden = !open;
    accountToggle.setAttribute('aria-expanded', String(open));
    if (open) $('account-menu').querySelector('a').focus();
  });
  document.addEventListener('click', event => {
    if (!event.target.closest('.header-actions')) closeAccount();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      if (document.body.classList.contains('menu-open')) { closeMenu(); $('menu-toggle').focus(); }
      if (!$('account-menu').hidden) { closeAccount(); accountToggle.focus(); }
    }
    if (event.key === 'Tab' && document.body.classList.contains('menu-open')) {
      const targets = [$('menu-toggle'), ...$('sidebar').querySelectorAll('nav a, .sidebar-bottom a')];
      const index = targets.indexOf(document.activeElement);
      event.preventDefault();
      targets[(index + (event.shiftKey ? -1 : 1) + targets.length) % targets.length].focus();
    }
  });
  async function api(path, signal) {
    const response = await fetch(path, { cache: 'no-store', signal });
    if (response.status === 401 || response.status === 403 || response.redirected) {
      const error = new Error('Your session ended. Sign in again to continue.'); error.session = true; throw error;
    }
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'This report could not load. Please try again.');
    return data;
  }
  function showError(error) {
    $('error').replaceChildren(document.createTextNode(error.message));
    if (error.session) {
      const link = document.createElement('a'); link.href = '/admin/login'; link.textContent = ' Sign in'; $('error').append(link);
    }
    $('error').hidden = false;
  }
  function row(values) {
    const tr = document.createElement('tr');
    for (const value of values) { const td = document.createElement('td'); td.textContent = value; tr.append(td); }
    return tr;
  }
  function renderAnalytics(data) {
    setText('total', number(data.total));
    setText('average', (data.total / data.days).toLocaleString(undefined, { maximumFractionDigits: 1 }));
    setText('period-label', `Last ${data.days} days · UTC`);
    setText('top-page', data.pages[0]?.path || '—');
    setText('top-page-count', data.pages.length ? `${number(data.pages[0].views)} page views` : 'No page views yet');
    const totals = new Map(data.daily.map(item => [item.day, item.views]));
    const days = Array.from({ length: data.days }, (_, index) => {
      const day = new Date(`${data.start}T00:00:00Z`); day.setUTCDate(day.getUTCDate() + index);
      const date = day.toISOString().slice(0, 10); return { date, views: totals.get(date) || 0 };
    });
    const max = Math.max(1, ...days.map(item => item.views));
    setText('chart-start', dateLabel(days[0].date));
    setText('chart-end', dateLabel(days.at(-1).date));
    $('traffic-chart').replaceChildren(...days.map(item => {
      const column = document.createElement('div'); column.className = 'bar-column'; column.tabIndex = 0;
      const label = `${dateLabel(item.date)}: ${number(item.views)} page views`;
      column.setAttribute('aria-label', label);
      const bar = document.createElement('div'); bar.className = 'bar'; bar.style.height = `${item.views / max * 100}%`;
      const tooltip = document.createElement('span'); tooltip.className = 'tooltip'; tooltip.textContent = label; tooltip.setAttribute('aria-hidden', 'true');
      column.append(bar, tooltip); return column;
    }));
    $('traffic-empty').hidden = data.total > 0;
    $('daily-totals').replaceChildren(...days.map(item => row([dateLabel(item.date), number(item.views)])));
    $('top-pages').replaceChildren(...data.pages.map(item => row([item.path, number(item.views)])));
    if (!data.pages.length) $('top-pages').append(row(['No page views recorded', '0']));
  }
  function renderSubscribers(data) {
    currentPage = data.page; currentCount = data.total;
    setText('subscriber-count', `${number(data.total)} ${query ? 'matching ' : ''}subscriber${data.total === 1 ? '' : 's'}`);
    $('subscribers').replaceChildren(...data.subscribers.map(item => row([item.name, item.email, dateLabel(item.subscribed_at)])));
    $('subscriber-empty').hidden = data.total > 0;
    setText('subscriber-empty', query ? 'No subscribers match your search. Try another name or email.' : 'No subscribers yet. Residents appear here after requesting campaign updates and giving email permission.');
    setText('page-label', `Page ${data.page} of ${data.pages} · 25 per page`);
    $('previous').disabled = data.page <= 1;
    $('next').disabled = data.page >= data.pages;
    $('export').disabled = !data.total;
  }
  async function load() {
    controller?.abort(); controller = new AbortController(); const current = controller;
    $('error').hidden = true; $('refresh').disabled = true;
    if (page === 'subscribers') { $('export').disabled = true; $('previous').disabled = true; $('next').disabled = true; }
    setText('status', 'Loading…');
    try {
      const path = page === 'analytics' ? `/api/admin/analytics?days=${$('days').value}` : `/api/admin/subscribers?q=${encodeURIComponent(query)}&page=${currentPage}`;
      const data = await api(path, current.signal);
      if (current !== controller) return;
      page === 'analytics' ? renderAnalytics(data) : renderSubscribers(data);
      setText('status', `Updated ${new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`);
    } catch (error) {
      if (error.name !== 'AbortError') { showError(error); setText('status', 'Report could not refresh. Any displayed figures are from the last successful load.'); }
    } finally { if (current === controller) $('refresh').disabled = false; }
  }
  $('refresh').addEventListener('click', load);
  if (page === 'analytics') $('days').addEventListener('change', load);
  else {
    $('search-form').addEventListener('submit', event => { event.preventDefault(); query = $('search').value.trim(); currentPage = 1; load(); });
    $('search').addEventListener('search', () => { if (!$('search').value) { query = ''; currentPage = 1; load(); } });
    $('previous').addEventListener('click', () => { currentPage--; load(); });
    $('next').addEventListener('click', () => { currentPage++; load(); });
    $('export').addEventListener('click', async () => {
      $('export').disabled = true; setText('status', 'Preparing CSV export…');
      try {
        const response = await fetch(`/api/admin/subscribers/export?q=${encodeURIComponent(query)}`, { cache: 'no-store' });
        if (response.status === 401 || response.status === 403 || response.redirected) { const error = new Error('Your session ended. Sign in again to export.'); error.session = true; throw error; }
        if (!response.ok || !response.headers.get('Content-Type')?.includes('text/csv')) throw new Error('The subscriber export failed. Please retry.');
        const blob = await response.blob();
        const url = URL.createObjectURL(blob); const link = document.createElement('a');
        link.href = url; link.download = `bridget-charles-subscribers-${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
        setText('status', 'Subscriber CSV downloaded.');
      } catch (error) { showError(error); setText('status', 'CSV export could not complete.'); }
      finally { $('export').disabled = !currentCount; }
    });
  }
  api('/api/admin/session').then(data => { setText('account-email', data.email); }).catch(showError);
  load();
})();

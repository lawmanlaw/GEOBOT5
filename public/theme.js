// Runs before the first paint so nobody gets a flash of the wrong mode
(function () { var m = 'auto'; try { m = JSON.parse(localStorage.getItem('gb5_mode')) || 'auto'; } catch (e) { /* private mode */ }
  var d = m === 'dark' || (m !== 'light' && matchMedia('(prefers-color-scheme:dark)').matches); document.documentElement.dataset.theme = d ? 'night' : 'day'; document.querySelector('meta[name=theme-color]').content = d ? '#0c1a2b' : '#dfe9f0'; })();

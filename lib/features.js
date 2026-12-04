// Feature & tech-stack detection.
//   ui     → tested against page markup + UI strings from JS bundles (product copy)
//   code   → tested against full markup + JS (library / integration signatures)
//   readme → tested against README text + topics + description
// All inputs are lower-cased before testing.

export const FEATURES = [
  { id: 'auth', label: 'Authentication',
    ui: /type=["']?password|\b(sign|log) ?in\b|\bsignin\b|\blogin\b/,
    code: /next-auth|firebase\/auth|supabase\.auth|@clerk|clerk\.com|auth0|accounts\.google\.com\/gsi/,
    readme: /\b(authentication|auth|login|log in|sign[ -]?in|oauth|jwt)\b/ },
  { id: 'signup', label: 'Sign-up / accounts',
    ui: /\bsign ?up\b|\bregister\b|create (an |your )?account/,
    readme: /\b(sign[ -]?up|registration|register|user accounts?)\b/ },
  { id: 'search', label: 'Search',
    ui: /type=["']?search|placeholder=["'][^"']*search|\bsearch\b/,
    readme: /\bsearch\b/ },
  { id: 'filters', label: 'Filters & sorting',
    ui: /\bfilter(s|ing)? by\b|\bsort by\b|\bfilters\b|\bclear filters\b/,
    readme: /\b(filter(s|ing)?|sort(ing)?)\b/ },
  { id: 'dashboard', label: 'Dashboard',
    ui: /\bdashboard\b|admin panel/,
    readme: /\b(dashboard|admin panel)\b/ },
  { id: 'charts', label: 'Charts & visualization',
    code: /chart\.js|chartjs|recharts|highcharts|apexcharts|echarts|plotly|\bd3[.-]|victory-|@nivo|chartist|tremor/,
    readme: /\b(charts?|graphs?|visuali[sz]ations?|plots?)\b/ },
  { id: 'maps', label: 'Maps & geo',
    code: /maps\.googleapis|leaflet|mapbox|openlayers|maplibre|google\.maps/,
    readme: /\b(maps?|geolocation|gis|geospatial|leaflet|mapbox)\b/ },
  { id: 'payments', label: 'Payments',
    ui: /\bcheckout\b|\bpay now\b|\bproceed to pay/,
    code: /js\.stripe\.com|@stripe\/|stripe\.com|checkout\.razorpay|razorpay\.com\/v1|paypal\.com\/sdk|paypalobjects\.com\/api\/checkout|braintreegateway|lemonsqueezy|paddle\.com/,
    readme: /\b(payments?|stripe|razorpay|paypal|checkout|subscriptions?)\b/ },
  { id: 'commerce', label: 'Cart / e-commerce',
    ui: /add to cart|\bcart\b|shopping bag|\bwishlist\b/,
    readme: /\b(cart|e-?commerce|online store|shop)\b/ },
  { id: 'upload', label: 'File upload',
    ui: /type=["']?file|\bupload\b|drag (and|&) drop/,
    code: /dropzone|uploadthing|cloudinary|filepond/,
    readme: /\b(uploads?|file sharing)\b/ },
  { id: 'export', label: 'Export / download',
    ui: /\bexport\b|download (as )?(csv|pdf|excel|report)|\.csv\b/,
    code: /jspdf|\bxlsx\b|sheetjs|papaparse|html2canvas|file-saver/,
    readme: /\b(export|download (as )?(csv|pdf|excel)|csv|pdf reports?)\b/ },
  { id: 'tables', label: 'Data tables',
    ui: /<table\b/,
    code: /ag-grid|@tanstack\/react-table|react-table|datatables|mui-datatables|handsontable/,
    readme: /\b(data ?tables?|tabular)\b/ },
  { id: 'forms', label: 'Forms / contact',
    ui: /<form\b|contact us|get in touch|send message/,
    code: /formspree|emailjs|react-hook-form|formik|web3forms/,
    readme: /\b(contact form|forms?)\b/ },
  { id: 'notify', label: 'Notifications',
    ui: /\bnotifications?\b/,
    code: /web-push|onesignal|react-toastify|sonner|notistack|firebase\/messaging/,
    readme: /\b(notifications?|alerts?|reminders?)\b/ },
  { id: 'chat', label: 'Chat / messaging',
    ui: /\bchat\b|\btype a message\b|send message/,
    code: /socket\.io|stream-chat|tawk\.to|crisp\.chat|intercom/,
    readme: /\b(chat|messaging)\b/ },
  { id: 'ai', label: 'AI / LLM',
    ui: /\bchatbot\b|ask ai|\bgpt\b|\bai assistant\b|\bgenerate with ai\b/,
    code: /api\.openai|openai|anthropic|generativelanguage|gemini|langchain|huggingface|groq/,
    readme: /\b(ai|llm|gpt|openai|gemini|claude|chatbot|machine learning|ml model)\b/ },
  { id: 'realtime', label: 'Real-time updates',
    code: /new websocket|socket\.io|pusher|firebase\/database|onsnapshot|supabase[^"']{0,40}realtime|ably/,
    readme: /\b(real[ -]?time|live updates)\b/ },
  { id: 'i18n', label: 'Multi-language',
    ui: /hreflang|select language|change language/,
    code: /i18next|react-intl|vue-i18n|next-intl|google_translate/,
    readme: /\b(i18n|multi[ -]?lingual|multi[ -]?language|translations?|locali[sz]ation)\b/ },
  { id: 'darkmode', label: 'Dark mode',
    ui: /dark ?mode|theme-toggle|toggle theme|light mode/,
    code: /prefers-color-scheme|next-themes/,
    readme: /\b(dark ?mode|light\/dark|theme toggle)\b/ },
  { id: 'pwa', label: 'PWA / offline',
    ui: /rel=["']?manifest/,
    code: /serviceworker\.register|navigator\.serviceworker|workbox/,
    readme: /\b(pwa|progressive web app|offline support|works offline)\b/ },
  { id: 'api', label: 'API / docs',
    ui: /swagger|openapi|api docs|api reference/,
    code: /graphql|apollo/,
    readme: /\b(rest api|graphql|api endpoints?|swagger|openapi)\b/ },
  { id: 'analytics', label: 'Analytics tracking',
    code: /googletagmanager|gtag\(|google-analytics|plausible\.io|umami|mixpanel|posthog|segment\.com|\/_vercel\/insights|@vercel\/analytics|clarity\.ms|hotjar/,
    readme: /\b(google analytics|plausible|posthog|mixpanel|umami)\b/ },
];

export const TECH = [
  { label: 'Next.js', code: /\/_next\/|__next_data__|next\/router/, readme: /\bnext\.?js\b|\bnextjs\b/ },
  { label: 'Nuxt', code: /__nuxt|\/_nuxt\//, readme: /\bnuxt/ },
  { label: 'React', code: /react-dom|data-reactroot|__reactfiber|react\.production|__react_devtools/, readme: /\breact(\.?js)?\b/ },
  { label: 'Vue', code: /vue\.runtime|data-v-[0-9a-f]{6,}|__vue__|vue\.global/, readme: /\bvue(\.?js)?\b/ },
  { label: 'Angular', code: /ng-version|zone\.js|@angular\/core/, readme: /\bangular\b/ },
  { label: 'Svelte', code: /svelte-[a-z0-9]{5,}|__sveltekit/, readme: /\bsvelte(kit)?\b/ },
  { label: 'Astro', code: /astro-island|data-astro-|\/_astro\//, readme: /\bastro\b/ },
  { label: 'Gatsby', code: /___gatsby|gatsby-/, readme: /\bgatsby\b/ },
  { label: 'Remix', code: /__remixcontext|window\.__remix/, readme: /\bremix\b/ },
  { label: 'Vite', code: /\/assets\/index-[\w-]{6,}\.(js|css)|@vite\//, readme: /\bvite\b/ },
  { label: 'Tailwind CSS', code: /tailwind|--tw-/, readme: /\btailwind/ },
  { label: 'Bootstrap', code: /bootstrap(\.bundle)?(\.min)?\.(css|js)|navbar-expand/, readme: /\bbootstrap\b/ },
  { label: 'Material UI', code: /muibutton|@mui\/|material-ui/, readme: /\b(material[ -]ui|mui)\b/ },
  { label: 'jQuery', code: /jquery/, readme: /\bjquery\b/ },
  { label: 'Three.js', code: /three\.module|three\.min|webglrenderer/, readme: /\bthree\.?js\b/ },
  { label: 'Firebase', code: /firebaseapp\.com|firebaseio|gstatic\.com\/firebasejs|firebase\/app/, readme: /\bfirebase\b/ },
  { label: 'Supabase', code: /supabase/, readme: /\bsupabase\b/ },
  { label: 'Streamlit', code: /streamlit/, readme: /\bstreamlit\b/ },
  { label: 'WordPress', code: /wp-content|wp-includes/, readme: /\bwordpress\b/ },
  { label: 'TypeScript', readme: /\btypescript\b/ },
  { label: 'Node / Express', readme: /\bexpress(\.?js)?\b|\bnode\.?js\b/ },
  { label: 'Flask', readme: /\bflask\b/ },
  { label: 'Django', readme: /\bdjango\b/ },
  { label: 'FastAPI', readme: /\bfastapi\b/ },
  { label: 'MongoDB', readme: /\bmongo(db)?\b|\bmongoose\b/ },
  { label: 'PostgreSQL', readme: /\bpostgres(ql)?\b/ },
  { label: 'MySQL', readme: /\bmysql\b/ },
  { label: 'Prisma', readme: /\bprisma\b/ },
];

export function detectFeatures({ ui = '', code = '', readme = '' }) {
  const out = [];
  for (const f of FEATURES) {
    const sources = [];
    if ((f.ui && ui && f.ui.test(ui)) || (f.code && code && f.code.test(code))) sources.push('site');
    if (f.readme && readme && f.readme.test(readme)) sources.push('readme');
    if (sources.length) out.push({ id: f.id, label: f.label, sources });
  }
  return out;
}

export function detectTech({ code = '', readme = '', language = '' }) {
  const out = [];
  for (const t of TECH) {
    const sources = [];
    if (t.code && code && t.code.test(code)) sources.push('site');
    if (t.readme && readme && t.readme.test(readme)) sources.push('readme');
    if (sources.length) out.push({ label: t.label, sources });
  }
  if (language && !out.some((t) => t.label.toLowerCase() === language.toLowerCase())) {
    out.push({ label: language, sources: ['repo'] });
  }
  return out;
}

export function detectHosting(finalUrl, headers = {}) {
  let host = '';
  try {
    host = new URL(finalUrl).hostname;
  } catch {}
  const server = (headers.server || '').toLowerCase();
  if (headers['x-vercel-id'] || server === 'vercel' || host.endsWith('.vercel.app')) return 'Vercel';
  if (headers['x-nf-request-id'] || server.includes('netlify') || /\.netlify\.(app|com)$/.test(host)) return 'Netlify';
  if (host.endsWith('.github.io') || server === 'github.com') return 'GitHub Pages';
  if (host.endsWith('.gitlab.io')) return 'GitLab Pages';
  if (headers['x-render-origin-server'] || host.endsWith('.onrender.com')) return 'Render';
  if (headers['fly-request-id'] || host.endsWith('.fly.dev')) return 'Fly.io';
  if (headers['x-railway-edge'] || server.includes('railway') || host.endsWith('.railway.app')) return 'Railway';
  if (host.endsWith('.herokuapp.com') || /vegur|heroku/i.test(headers.via || '')) return 'Heroku';
  if (/\.(firebaseapp\.com|web\.app)$/.test(host)) return 'Firebase Hosting';
  if (host.endsWith('.pages.dev') || host.endsWith('.workers.dev')) return 'Cloudflare Pages';
  if (host.endsWith('.amplifyapp.com')) return 'AWS Amplify';
  if (/\.azure(websites|staticapps)\.net$/.test(host)) return 'Azure';
  if (host.endsWith('.streamlit.app')) return 'Streamlit Cloud';
  if (host.endsWith('.surge.sh')) return 'Surge';
  if (host.endsWith('.replit.app') || host.endsWith('.repl.co')) return 'Replit';
  if (headers['x-amz-cf-id']) return 'AWS CloudFront';
  if (headers['cf-ray'] || server === 'cloudflare') return 'Cloudflare';
  return server ? server.split('/')[0].slice(0, 30) : '';
}

const PARKED = /domain (is )?for sale|this domain (may be|is) for sale|buy this domain|parked (free|domain)|sedoparking|domain has expired|hugedomains|this domain name is available/;
const NOT_FOUND_TITLE = /^(404|page not found|not found|site not found|deployment not found|error)\b/;
const FAILED_DEPLOY = /there isn.t a github pages site here|deployment_not_found|this deployment (cannot be found|is not available)|no such app|application error|site not found · github pages/;

/** live | restricted | parked | down | unreachable */
export function classify(probe, page) {
  if (!probe.ok) return 'unreachable';
  const s = probe.status;
  if (s === 401 || s === 403) return 'restricted';
  if (s < 200 || s >= 400) return 'down';
  const body = (probe.body || '').slice(0, 100_000).toLowerCase();
  if (FAILED_DEPLOY.test(body)) return 'down';
  if (PARKED.test(body)) return 'parked';
  if (page && NOT_FOUND_TITLE.test(page.title.toLowerCase())) return 'down';
  return 'live';
}

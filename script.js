const API_KEY = "58a9efacb58c4a3e8d4a48797ca7f876";

// Flip to false once everything is working the way you want —
// these logs are just so you can see exactly what URL is being
// requested and exactly what NewsAPI sends back.
const DEBUG = true;
function debugLog(...args) {
    if (DEBUG) console.log(...args);
}

const newsContainer = document.getElementById("news-container");
const searchInput = document.getElementById("search-input");
const searchBtn = document.getElementById("search-btn");

// =====================================================
// RACE-CONDITION GUARD
//
// fetchNews() and searchNews() both write into newsContainer.
// Without this, if you click a category and then quickly type
// a search (or vice versa), BOTH fetches run concurrently —
// and whichever one's network response arrives last wins,
// even if it was the one you issued first. That's how a search
// for "salman khan" can get silently overwritten by a category
// feed that happened to resolve later.
//
// Fix: every call gets a ticket number. Only the response that
// matches the *current* (latest-issued) ticket is allowed to
// render. Anything older is discarded as stale.
// =====================================================
let activeRequestId = 0;

// =====================================================
// UI TRANSLATIONS
// Only the site's own labels are translated here.
// Article titles/descriptions come from NewsAPI and stay
// in whatever language the source published them in —
// NewsAPI's language filter doesn't include Hindi or Marathi,
// so we can't ask the API itself for translated articles.
// =====================================================
const translations = {
    en: {
        tagline: "Your Trusted Source of Information",
        nav: ["Home", "National", "International", "Business", "Technology", "Sports", "Health", "Entertainment"],
        searchPlaceholder: "Search news, topics, keywords...",
        breaking: "🔴 Welcome to Global News Portal — Stay updated with the latest headlines from around the world",
        latestNews: "Latest News",
        viewAll: "View All →",
        loading: "Loading News...",
        failed: "Failed to load news.",
        noResults: "No articles found."
    },
    hi: {
        tagline: "आपका विश्वसनीय समाचार स्रोत",
        nav: ["होम", "राष्ट्रीय", "अंतरराष्ट्रीय", "व्यापार", "तकनीक", "खेल", "स्वास्थ्य", "मनोरंजन"],
        searchPlaceholder: "समाचार, विषय खोजें...",
        breaking: "🔴 ग्लोबल न्यूज़ पोर्टल में आपका स्वागत है — दुनिया की ताज़ा खबरों से जुड़े रहें",
        latestNews: "ताज़ा खबरें",
        viewAll: "सभी देखें →",
        loading: "समाचार लोड हो रहे हैं...",
        failed: "समाचार लोड करने में विफल।",
        noResults: "कोई समाचार नहीं मिला।"
    },
    mr: {
        tagline: "तुमचा विश्वासू बातम्यांचा स्रोत",
        nav: ["मुख्यपृष्ठ", "राष्ट्रीय", "आंतरराष्ट्रीय", "व्यवसाय", "तंत्रज्ञान", "क्रीडा", "आरोग्य", "मनोरंजन"],
        searchPlaceholder: "बातम्या, विषय शोधा...",
        breaking: "🔴 ग्लोबल न्यूज पोर्टलवर आपले स्वागत आहे — जगभरातील ताज्या बातम्यांसह अपडेट रहा",
        latestNews: "ताज्या बातम्या",
        viewAll: "सर्व पहा →",
        loading: "बातम्या लोड होत आहेत...",
        failed: "बातम्या लोड करण्यात अयशस्वी.",
        noResults: "कोणत्याही बातम्या आढळल्या नाहीत."
    }
};

let currentLang = "en";

function applyLanguage(lang) {
    const t = translations[lang];
    if (!t) return;
    currentLang = lang;

    document.querySelectorAll(".main-nav [data-category]").forEach((link, i) => {
        if (t.nav[i]) link.textContent = t.nav[i];
    });

    const tagline = document.querySelector(".logo-text span");
    if (tagline) tagline.textContent = t.tagline;

    searchInput.placeholder = t.searchPlaceholder;

    const tickerText = document.querySelector(".ticker-content p");
    if (tickerText) tickerText.textContent = t.breaking;

    const sectionTitle = document.querySelector(".section-header h2");
    if (sectionTitle) sectionTitle.textContent = t.latestNews;

    const viewAllLink = document.querySelector(".section-header a");
    if (viewAllLink) viewAllLink.textContent = t.viewAll;

    document.querySelectorAll("[data-lang]").forEach(a => {
        a.classList.toggle("active-lang", a.getAttribute("data-lang") === lang);
    });
}

document.querySelectorAll("[data-lang]").forEach(link => {
    link.addEventListener("click", (e) => {
        e.preventDefault();
        applyLanguage(link.getAttribute("data-lang"));
    });
});

// =====================================================
// Small helper so article text from the API can never
// break the page layout or inject markup.
// =====================================================
function escapeHtml(str) {
    if (!str) return "";
    return str
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

// =====================================================
// CATEGORY → REQUEST STRATEGY
//
// NewsAPI's /v2/top-headlines endpoint, filtered by
// country=in, has very sparse/unreliable coverage for some
// categories — most Indian sources in NewsAPI's index aren't
// tagged into "general" or "entertainment" buckets, so those
// two often come back with zero articles (or, for categories
// that DO return something, articles that have nothing to do
// with the category).
//
// For the categories below we instead hit /v2/everything,
// scoped to a handful of major Indian outlets via the
// `domains` param, which has much better coverage than
// top-headlines does for India. Add more entries here if you
// find other categories (e.g. "health") are also coming back
// empty for you.
// =====================================================
const INDIA_DOMAINS = "timesofindia.indiatimes.com,ndtv.com,thehindu.com,hindustantimes.com,indianexpress.com";

const EVERYTHING_FALLBACK = {
    general: {
        domains: INDIA_DOMAINS,
        q: null
    },
    entertainment: {
        domains: "timesofindia.indiatimes.com,ndtv.com,hindustantimes.com,bollywoodhungama.com",
        q: "bollywood OR entertainment OR celebrity OR movie"
    },
    // Adding fallbacks for the empty categories
    business: {
        domains: INDIA_DOMAINS,
        q: "business OR finance OR economy OR market OR startup"
    },
    technology: {
        domains: INDIA_DOMAINS,
        q: "technology OR tech OR AI OR software OR smartphone OR gadget"
    },
    sports: {
        domains: INDIA_DOMAINS,
        q: "sports OR cricket OR football OR tennis OR olympics"
    },
    health: {
        domains: INDIA_DOMAINS,
        q: "health OR medical OR disease OR hospital OR wellness"
    }
};
function buildNewsUrl(category) {
    const fallback = EVERYTHING_FALLBACK[category];

    if (fallback) {
        const params = new URLSearchParams({
            domains: fallback.domains,
            sortBy: "publishedAt",
            language: "en",
            apiKey: API_KEY
        });
        if (fallback.q) params.set("q", fallback.q);
        return `https://newsapi.org/v2/everything?${params.toString()}`;
    }

    const params = new URLSearchParams({
        country: "in",
        category,
        apiKey: API_KEY
    });
    return `https://newsapi.org/v2/top-headlines?${params.toString()}`;
}

// =====================================================
// FETCH NEWS (homepage + category clicks)
// =====================================================
async function fetchNews(category = "general") {
    const requestId = ++activeRequestId;

    newsContainer.innerHTML = `<h2>${translations[currentLang].loading}</h2>`;

    const url = buildNewsUrl(category);
    debugLog("[fetchNews] category:", category, "(request #" + requestId + ")");
    debugLog("[fetchNews] URL:", url);

    try {
        const response = await fetch(url);
        const data = await response.json();

        if (requestId !== activeRequestId) {
            debugLog("[fetchNews] ignoring stale response for category:", category, "(request #" + requestId + ", current is #" + activeRequestId + ")");
            return;
        }

        debugLog("[fetchNews] status:", response.status, "totalResults:", data.totalResults, "articles:", data.articles?.length);
        debugLog("[fetchNews] full response:", data);

        if (data.status === "error") {
            throw new Error(data.message || "Unknown API error");
        }

        displayNews(data.articles);
    } catch (error) {
        if (requestId !== activeRequestId) return;
        showError(error);
    }
}

// =====================================================
// SEARCH NEWS
// =====================================================
// =====================================================
// SEARCH NEWS
// =====================================================
async function searchNews() {
    const query = searchInput.value.trim();
    if (!query) return;

    // 1. ADD THIS: Issue a new ticket for the search request
    const requestId = ++activeRequestId;

    // 2. UX BONUS: Remove 'active' class from nav links since we are no longer viewing a specific category
    document.querySelectorAll("[data-category]").forEach(l => l.classList.remove("active"));

    newsContainer.innerHTML = `<h2>${translations[currentLang].loading}</h2>`;

    const url = `https://newsapi.org/v2/everything?q=${encodeURIComponent(query)}&sortBy=publishedAt&apiKey=${API_KEY}`;
    debugLog("[searchNews] query:", query);
    debugLog("[searchNews] URL:", url);

    try {
        const response = await fetch(url);
        const data = await response.json();

        // 3. ADD THIS: Guard against stale responses overwriting newer clicks
        if (requestId !== activeRequestId) {
            debugLog("[searchNews] ignoring stale response for query:", query, "(request #" + requestId + ")");
            return;
        }

        debugLog("[searchNews] status:", response.status, "totalResults:", data.totalResults, "articles:", data.articles?.length);
        debugLog("[searchNews] full response:", data);

        if (data.status === "error") {
            throw new Error(data.message || "Unknown API error");
        }

        displayNews(data.articles);
    } catch (error) {
        // 4. ADD THIS: Don't show errors if the user has already moved on
        if (requestId !== activeRequestId) return;
        showError(error);
    }
}
// =====================================================
// DISPLAY NEWS
// =====================================================
function displayNews(articles) {
    newsContainer.innerHTML = "";

    if (!Array.isArray(articles) || articles.length === 0) {
        newsContainer.innerHTML = `<h2>${translations[currentLang].noResults}</h2>`;
        return;
    }

    articles.forEach(article => {
        const newsCard = document.createElement("article");
        newsCard.classList.add("news-card");

        newsCard.innerHTML = `
            <div class="card-image">
                <img src="${article.urlToImage || 'https://via.placeholder.com/400'}" alt="News Image">
            </div>
            <div class="card-body">
                <h3>${escapeHtml(article.title) || "Untitled"}</h3>
                <p>${escapeHtml(article.description) || "No description available"}</p>
                <div class="card-meta">
                    <span>${escapeHtml(article.source?.name) || "Unknown source"}</span>
                    <a href="${article.url}" target="_blank" rel="noopener">Read More</a>
                </div>
            </div>
        `;

        newsContainer.appendChild(newsCard);
    });
}

// =====================================================
// SEARCH TRIGGERS — click or Enter key
// =====================================================
searchBtn.addEventListener("click", searchNews);
searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") searchNews();
});

// =====================================================
// CATEGORY NAV
// =====================================================
document.querySelectorAll("[data-category]").forEach(link => {
    link.addEventListener("click", (e) => {
        e.preventDefault();

        document.querySelectorAll("[data-category]").forEach(l => l.classList.remove("active"));
        link.classList.add("active");

        fetchNews(link.getAttribute("data-category"));
    });
});

// =====================================================
// INITIAL LOAD (just once — the old file called this twice)
// =====================================================
fetchNews();
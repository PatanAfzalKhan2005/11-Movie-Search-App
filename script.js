(() => {
	"use strict";

	const API_KEY = "3c90f966";
	const API_BASE = "https://www.omdbapi.com/";
	const STORAGE_KEYS = {
		favorites: "movieSearch.favorites",
		history: "movieSearch.history",
		theme: "movieSearch.theme",
	};

	const dom = {
		searchForm: document.getElementById("searchForm"),
		searchInput: document.getElementById("searchInput"),
		searchButton: document.getElementById("searchButton"),
		yearFilter: document.getElementById("yearFilter"),
		typeFilter: document.getElementById("typeFilter"),
		sortFilter: document.getElementById("sortFilter"),
		clearFilters: document.getElementById("clearFilters"),
		moviesGrid: document.getElementById("moviesGrid"),
		loader: document.getElementById("loader"),
		sentinel: document.getElementById("sentinel"),
		errorBanner: document.getElementById("errorBanner"),
		modal: document.getElementById("modal"),
		modalBody: document.getElementById("modalBody"),
		modalClose: document.getElementById("modalClose"),
		themeToggle: document.getElementById("themeToggle"),
		historyList: document.getElementById("historyList"),
		favoritesList: document.getElementById("favoritesList"),
		backToTop: document.getElementById("backToTop"),
		emptyState: document.getElementById("emptyState"),
	};

	const state = {
		query: "",
		page: 1,
		hasMore: false,
		isLoading: false,
		results: [],
		filtered: [],
		cache: new Map(),
		detailsCache: new Map(),
		favorites: new Map(),
		history: [],
		filters: {
			year: "",
			type: "",
			sort: "title-asc",
		},
		observer: null,
		lastRequestId: 0,
	};

	const numberFormatter = new Intl.NumberFormat("en-US");

	const debounce = (fn, delay) => {
		let timer;
		return (...args) => {
			window.clearTimeout(timer);
			timer = window.setTimeout(() => fn(...args), delay);
		};
	};

	const safeText = (value, fallback = "N/A") => (value && value !== "N/A" ? value : fallback);

	const showError = (message) => {
		dom.errorBanner.textContent = message;
		dom.errorBanner.hidden = false;
	};

	const clearError = () => {
		dom.errorBanner.hidden = true;
		dom.errorBanner.textContent = "";
	};

	const showLoader = (show) => {
		dom.loader.hidden = !show;
	};

	const showEmptyState = (show) => {
		dom.emptyState.hidden = !show;
	};

	const getCacheKey = (query, page, filters) => {
		return JSON.stringify({ query, page, year: filters.year, type: filters.type });
	};

	const saveFavorites = () => {
		const data = Array.from(state.favorites.values());
		localStorage.setItem(STORAGE_KEYS.favorites, JSON.stringify(data));
	};

	const loadFavorites = () => {
		const data = JSON.parse(localStorage.getItem(STORAGE_KEYS.favorites) || "[]");
		state.favorites = new Map(data.map((item) => [item.imdbID, item]));
	};

	const saveHistory = () => {
		localStorage.setItem(STORAGE_KEYS.history, JSON.stringify(state.history));
	};

	const loadHistory = () => {
		state.history = JSON.parse(localStorage.getItem(STORAGE_KEYS.history) || "[]");
	};

	const renderHistory = () => {
		dom.historyList.innerHTML = "";
		state.history.forEach((term) => {
			const button = document.createElement("button");
			button.className = "chip";
			button.type = "button";
			button.textContent = term;
			button.setAttribute("data-term", term);
			dom.historyList.appendChild(button);
		});
	};

	const renderFavorites = () => {
		dom.favoritesList.innerHTML = "";
		if (state.favorites.size === 0) {
			const empty = document.createElement("p");
			empty.className = "subtitle";
			empty.textContent = "No favorites yet. Save a few movies to see them here.";
			dom.favoritesList.appendChild(empty);
			return;
		}
		state.favorites.forEach((movie) => {
			const item = document.createElement("div");
			item.className = "favorite-item";
			item.innerHTML = `
				<span>${movie.Title}</span>
				<div class="card-actions">
					<button class="btn ghost" data-action="details" data-id="${movie.imdbID}" type="button">Details</button>
					<button class="btn ghost" data-action="remove" data-id="${movie.imdbID}" type="button">Remove</button>
				</div>
			`;
			dom.favoritesList.appendChild(item);
		});
	};

	const toggleFavorite = (movie) => {
		if (state.favorites.has(movie.imdbID)) {
			state.favorites.delete(movie.imdbID);
		} else {
			state.favorites.set(movie.imdbID, movie);
		}
		saveFavorites();
		renderFavorites();
		renderMovies(state.filtered, false);
	};

	const applyFilters = () => {
		const { year, type, sort } = state.filters;
		let filtered = [...state.results];

		if (year) {
			filtered = filtered.filter((movie) => movie.Year && movie.Year.startsWith(year));
		}

		if (type) {
			filtered = filtered.filter((movie) => movie.Type === type);
		}

		filtered = sortMovies(filtered, sort);
		state.filtered = filtered;
	};

	const sortMovies = (movies, sort) => {
		const sorted = [...movies];
		if (sort === "title-asc") {
			sorted.sort((a, b) => a.Title.localeCompare(b.Title));
		} else if (sort === "year-desc") {
			sorted.sort((a, b) => Number(b.Year) - Number(a.Year));
		} else if (sort === "year-asc") {
			sorted.sort((a, b) => Number(a.Year) - Number(b.Year));
		}
		return sorted;
	};

	const renderSkeletons = (count = 8) => {
		dom.moviesGrid.innerHTML = "";
		showEmptyState(false);
		for (let i = 0; i < count; i += 1) {
			const card = document.createElement("div");
			card.className = "skeleton-card";
			card.innerHTML = `
				<div class="skeleton-block skeleton-poster"></div>
				<div class="skeleton-block"></div>
				<div class="skeleton-block short"></div>
			`;
			dom.moviesGrid.appendChild(card);
		}
	};

	const renderMovies = (movies, append = false) => {
		if (!append) {
			dom.moviesGrid.innerHTML = "";
		}

		if (movies.length === 0) {
			showEmptyState(true);
			return;
		}

		showEmptyState(false);

		movies.forEach((movie, index) => {
			const card = document.createElement("article");
			card.className = "movie-card";
			card.style.setProperty("--delay", `${Math.min(index * 80, 400)}ms`);
			card.setAttribute("role", "listitem");

			const isFavorite = state.favorites.has(movie.imdbID);
			const posterHtml = movie.Poster && movie.Poster !== "N/A"
				? `<img src="${movie.Poster}" alt="${movie.Title} poster" loading="lazy" />`
				: "";
			const posterClass = posterHtml ? "poster" : "poster placeholder";

			card.innerHTML = `
				<div class="${posterClass}">
					${posterHtml}
				</div>
				<div class="card-body">
					<div class="card-title">${movie.Title}</div>
					<div class="meta">
						<span>${safeText(movie.Year)}</span>
						<span>${safeText(movie.Type)}</span>
					</div>
					<div class="card-actions">
						<button class="btn primary" data-action="details" data-id="${movie.imdbID}" type="button">
							View Details
						</button>
						<button
							class="fav-btn ${isFavorite ? "active" : ""}"
							data-action="favorite"
							data-id="${movie.imdbID}"
							aria-pressed="${isFavorite}"
							type="button"
						>
							${isFavorite ? "Saved" : "Save"}
						</button>
					</div>
				</div>
			`;
			dom.moviesGrid.appendChild(card);
		});
	};

	const updateHistory = (query) => {
		if (!query) return;
		state.history = [query, ...state.history.filter((item) => item !== query)].slice(0, 8);
		saveHistory();
		renderHistory();
	};

	const updateFiltersFromUI = () => {
		state.filters.year = dom.yearFilter.value.trim();
		state.filters.type = dom.typeFilter.value;
		state.filters.sort = dom.sortFilter.value;
	};

	const buildSearchParams = (query, page, filters) => {
		const params = new URLSearchParams({
			apikey: API_KEY,
			s: query,
			page: String(page),
		});
		if (filters.type) params.set("type", filters.type);
		if (filters.year) params.set("y", filters.year);
		return params;
	};

	const fetchWithTimeout = async (url, timeout = 12000) => {
		const controller = new AbortController();
		const timer = window.setTimeout(() => controller.abort(), timeout);
		try {
			const response = await fetch(url, { signal: controller.signal });
			return response;
		} finally {
			window.clearTimeout(timer);
		}
	};

	const fetchMovies = async (query, page, filters, requestId) => {
		if (API_KEY === "YOUR_API_KEY") {
			throw new Error("Please set your OMDb API key in script.js to start searching.");
		}

		const cacheKey = getCacheKey(query, page, filters);
		if (state.cache.has(cacheKey)) {
			return state.cache.get(cacheKey);
		}

		const params = buildSearchParams(query, page, filters);
		const response = await fetchWithTimeout(`${API_BASE}?${params.toString()}`);
		if (!response.ok) {
			throw new Error("Network error. Please try again.");
		}
		const data = await response.json();
		if (requestId !== state.lastRequestId) {
			return null;
		}
		if (data.Response === "False") {
			if (data.Error && data.Error.toLowerCase().includes("limit")) {
				throw new Error("Rate limit reached. Please wait and try again.");
			}
			return { movies: [], total: 0, error: data.Error };
		}

		const total = Number(data.totalResults || 0);
		const result = { movies: data.Search || [], total };
		state.cache.set(cacheKey, result);
		return result;
	};

	const searchMovies = async (query) => {
		if (!query) return;
		clearError();
		state.query = query;
		state.page = 1;
		state.results = [];
		state.hasMore = false;
		showLoader(false);
		renderSkeletons();

		const requestId = ++state.lastRequestId;
		state.isLoading = true;

		try {
			updateFiltersFromUI();
			const response = await fetchMovies(query, state.page, state.filters, requestId);
			if (!response) return;
			if (response.error) {
				showError(response.error);
			}
			state.results = response.movies || [];
			state.hasMore = response.total > state.results.length;
			applyFilters();
			renderMovies(state.filtered);
			updateHistory(query);
		} catch (error) {
			showError(error.message || "Something went wrong. Please try again.");
			dom.moviesGrid.innerHTML = "";
			showEmptyState(true);
		} finally {
			state.isLoading = false;
		}
	};

	const fetchNextPage = async () => {
		if (state.isLoading || !state.hasMore) return;
		state.isLoading = true;
		showLoader(true);
		const requestId = ++state.lastRequestId;

		try {
			const nextPage = state.page + 1;
			const response = await fetchMovies(state.query, nextPage, state.filters, requestId);
			if (!response) return;
			if (response.error) {
				showError(response.error);
				state.hasMore = false;
				return;
			}
			state.page = nextPage;
			state.results = [...state.results, ...response.movies];
			state.hasMore = response.total > state.results.length;
			applyFilters();
			renderMovies(state.filtered, false);
		} catch (error) {
			showError(error.message || "Unable to fetch more results.");
		} finally {
			showLoader(false);
			state.isLoading = false;
		}
	};

	const fetchMovieDetails = async (imdbID) => {
		if (state.detailsCache.has(imdbID)) {
			return state.detailsCache.get(imdbID);
		}
		const params = new URLSearchParams({
			apikey: API_KEY,
			i: imdbID,
			plot: "full",
		});
		const response = await fetchWithTimeout(`${API_BASE}?${params.toString()}`);
		if (!response.ok) {
			throw new Error("Unable to load details.");
		}
		const data = await response.json();
		if (data.Response === "False") {
			throw new Error(data.Error || "No details found.");
		}
		state.detailsCache.set(imdbID, data);
		return data;
	};

	const formatBoxOffice = (value) => {
		if (!value || value === "N/A") return "N/A";
		const numeric = Number(String(value).replace(/[^0-9]/g, ""));
		if (Number.isNaN(numeric) || numeric === 0) return value;
		return `$${numberFormatter.format(numeric)}`;
	};

	const renderModal = (details) => {
		const posterHtml = details.Poster && details.Poster !== "N/A"
			? `<img src="${details.Poster}" alt="${details.Title} poster" />`
			: `<div class="poster placeholder" style="height: 320px;"></div>`;

		dom.modalBody.innerHTML = `
			${posterHtml}
			<div>
				<h3>${safeText(details.Title)}</h3>
				<p>${safeText(details.Plot)}</p>
				<div class="tag-row">
					<span class="tag">${safeText(details.Genre)}</span>
					<span class="tag">${safeText(details.Runtime)}</span>
					<span class="tag">IMDB ${safeText(details.imdbRating)}</span>
				</div>
				<p><strong>Director:</strong> ${safeText(details.Director)}</p>
				<p><strong>Actors:</strong> ${safeText(details.Actors)}</p>
				<p><strong>Box Office:</strong> ${formatBoxOffice(details.BoxOffice)}</p>
			</div>
		`;
	};

	const openModal = async (imdbID) => {
		dom.modal.classList.add("show");
		dom.modal.setAttribute("aria-hidden", "false");
		dom.modalBody.innerHTML = `
			<div class="skeleton-card" style="width: 220px; height: 320px;"></div>
			<div>
				<div class="skeleton-block"></div>
				<div class="skeleton-block"></div>
				<div class="skeleton-block short"></div>
			</div>
		`;
		try {
			const details = await fetchMovieDetails(imdbID);
			renderModal(details);
		} catch (error) {
			dom.modalBody.innerHTML = `<p>${error.message}</p>`;
		}
	};

	const closeModal = () => {
		dom.modal.classList.remove("show");
		dom.modal.setAttribute("aria-hidden", "true");
	};

	const setupInfiniteScroll = () => {
		if (state.observer) {
			state.observer.disconnect();
		}
		state.observer = new IntersectionObserver(
			(entries) => {
				const entry = entries[0];
				if (entry.isIntersecting && state.query) {
					fetchNextPage();
				}
			},
			{ rootMargin: "200px" }
		);
		state.observer.observe(dom.sentinel);
	};

	const toggleTheme = () => {
		const currentTheme = document.body.dataset.theme === "light" ? "dark" : "light";
		document.body.dataset.theme = currentTheme;
		localStorage.setItem(STORAGE_KEYS.theme, currentTheme);
	};

	const loadTheme = () => {
		const stored = localStorage.getItem(STORAGE_KEYS.theme);
		if (stored) {
			document.body.dataset.theme = stored;
		}
	};

	const handleSearchSubmit = (event) => {
		event.preventDefault();
		const query = dom.searchInput.value.trim();
		if (!query) {
			showError("Please enter a movie or series name.");
			return;
		}
		searchMovies(query);
	};

	const handleFiltersChange = () => {
		updateFiltersFromUI();
		applyFilters();
		renderMovies(state.filtered);
	};

	const handleClearFilters = () => {
		dom.yearFilter.value = "";
		dom.typeFilter.value = "";
		dom.sortFilter.value = "title-asc";
		updateFiltersFromUI();
		applyFilters();
		renderMovies(state.filtered);
	};

	const handleGridClick = (event) => {
		const action = event.target.getAttribute("data-action");
		const id = event.target.getAttribute("data-id");
		if (!action || !id) return;

		if (action === "details") {
			openModal(id);
		}
		if (action === "favorite") {
			const movie = state.results.find((item) => item.imdbID === id);
			if (movie) toggleFavorite(movie);
		}
	};

	const handleFavoritesClick = (event) => {
		const action = event.target.getAttribute("data-action");
		const id = event.target.getAttribute("data-id");
		if (!action || !id) return;
		if (action === "details") {
			openModal(id);
		}
		if (action === "remove") {
			state.favorites.delete(id);
			saveFavorites();
			renderFavorites();
			renderMovies(state.filtered, false);
		}
	};

	const handleHistoryClick = (event) => {
		const term = event.target.getAttribute("data-term");
		if (!term) return;
		dom.searchInput.value = term;
		searchMovies(term);
	};

	const handleScroll = () => {
		if (window.scrollY > 400) {
			dom.backToTop.classList.add("show");
		} else {
			dom.backToTop.classList.remove("show");
		}
	};

	const bindEvents = () => {
		dom.searchForm.addEventListener("submit", handleSearchSubmit);
		dom.searchInput.addEventListener("input", debounce(() => {
			const query = dom.searchInput.value.trim();
			if (query.length >= 3) {
				searchMovies(query);
			}
		}, 500));
		dom.yearFilter.addEventListener("input", handleFiltersChange);
		dom.typeFilter.addEventListener("change", handleFiltersChange);
		dom.sortFilter.addEventListener("change", handleFiltersChange);
		dom.clearFilters.addEventListener("click", handleClearFilters);
		dom.moviesGrid.addEventListener("click", handleGridClick);
		dom.favoritesList.addEventListener("click", handleFavoritesClick);
		dom.historyList.addEventListener("click", handleHistoryClick);
		dom.modalClose.addEventListener("click", closeModal);
		dom.modal.addEventListener("click", (event) => {
			if (event.target === dom.modal) closeModal();
		});
		dom.themeToggle.addEventListener("click", toggleTheme);
		dom.backToTop.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
		window.addEventListener("keydown", (event) => {
			if (event.key === "Escape") closeModal();
		});
		window.addEventListener("scroll", handleScroll);
	};

	const init = () => {
		loadTheme();
		loadFavorites();
		loadHistory();
		renderFavorites();
		renderHistory();
		setupInfiniteScroll();
		bindEvents();
		showEmptyState(true);
	};

	init();
})();

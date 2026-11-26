// --- Application State ---
let trailData = [];
let currentStopIndex = 0;
let userCoords = null;
let map, userMarker;
let markers = [];
let isTrackingLocation = false;

// Persisted Progress State
let discoveredStops = new Set(JSON.parse(localStorage.getItem('houghton_discovered') || '[]'));
let solvedPuzzles = new Set(JSON.parse(localStorage.getItem('houghton_solved') || '[]'));
let skippedPuzzles = new Set(JSON.parse(localStorage.getItem('houghton_skipped') || '[]'));

const HOUGHTON_COORDS = [54.8420, -1.4680];

// --- Initialize App ---
document.addEventListener("DOMContentLoaded", () => {
  initMap();
  loadTrailData();
  bindUIEvents();
  registerServiceWorker();
});

function saveQuestProgress() {
  localStorage.setItem('houghton_discovered', JSON.stringify([...discoveredStops]));
  localStorage.setItem('houghton_solved', JSON.stringify([...solvedPuzzles]));
  localStorage.setItem('houghton_skipped', JSON.stringify([...skippedPuzzles]));
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js')
        .then((reg) => console.log('ServiceWorker registered:', reg.scope))
        .catch((err) => console.warn('ServiceWorker registration failed:', err));
    });
  }
}

// 1. Initialize Map
function initMap() {
  map = L.map('map', { zoomControl: false }).setView(HOUGHTON_COORDS, 16);

  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, DeLorme, NAVTEQ, USGS, TomTom',
    maxZoom: 19
  }).addTo(map);
}

// 2. Fetch Data
async function loadTrailData() {
  try {
    const res = await fetch('./data/trail-data.json');
    trailData = await res.json();
    renderMarkers();
    renderListView();
  } catch (err) {
    console.error("Error loading trail-data.json:", err);
  }
}

// 3. Render Uniform Anonymous Mystery Pins (No dashed route line)
function renderMarkers() {
  markers.forEach(m => map.removeLayer(m));
  markers = [];

  trailData.forEach((stop, index) => {
    const isCompleted = isStopCompleted(stop);
    const pinSymbol = isCompleted ? '✓' : '?';

    const customIcon = L.divIcon({
      className: `custom-pin ${isCompleted ? 'discovered' : ''}`,
      html: `<span>${pinSymbol}</span>`,
      iconSize: [34, 34],
      iconAnchor: [17, 34]
    });

    const marker = L.marker([stop.coords.lat, stop.coords.lng], { icon: customIcon })
      .addTo(map)
      .on('click', () => openStoryDrawer(index));

    markers.push(marker);
  });

  if (markers.length > 0) {
    const group = L.featureGroup(markers);
    map.fitBounds(group.getBounds(), { padding: [50, 50], maxZoom: 16 });
  }
}

function isStopCompleted(stop) {
  return stop.puzzle ? solvedPuzzles.has(stop.id) : discoveredStops.has(stop.id);
}

// 4. Populate List View (Uniform icons for unvisited stops)
function renderListView() {
  const container = document.getElementById('stops-list');
  if (!container) return;
  container.innerHTML = '';

  trailData.forEach((stop, index) => {
    const distanceText = userCoords 
      ? `${Math.round(calculateDistance(userCoords.lat, userCoords.lng, stop.coords.lat, stop.coords.lng))}m away`
      : 'Mystery Stop';

    const isCompleted = isStopCompleted(stop);
    const statusIcon = isCompleted ? '✅' : '📍';

    const card = document.createElement('div');
    card.className = 'list-card';
    card.innerHTML = `
      <div>
        <h3>${statusIcon} ${stop.title}</h3>
        <p>${stop.era}</p>
      </div>
      <span class="distance">${distanceText} ➔</span>
    `;
    card.addEventListener('click', () => {
      switchView('map');
      openStoryDrawer(index);
    });
    container.appendChild(card);
  });
}

// 5. Open Story & Jigsaw Drawer
function openStoryDrawer(index) {
  currentStopIndex = index;
  const stop = trailData[index];

  document.getElementById('mini-audio-bar').classList.add('hidden');
  discoveredStops.add(stop.id);
  saveQuestProgress();

  const hasUnsolvedPuzzle = stop.puzzle && !solvedPuzzles.has(stop.id);

  document.getElementById('story-stop-num').innerText = hasUnsolvedPuzzle
    ? `MYSTERY CHALLENGE • SOLVE TO UNLOCK`
    : `MYSTERY LOCATION • DISCOVERED`;
  document.getElementById('story-title').innerText = stop.title;
  document.getElementById('story-era').innerText = `${stop.era} • ${stop.category}`;
  document.getElementById('story-description').innerText = stop.description;

  const puzzleGate = document.getElementById('puzzle-gate');
  const unlockedContent = document.getElementById('unlocked-story-content');
  const congratsBanner = document.getElementById('puzzle-congrats-banner');

  if (hasUnsolvedPuzzle) {
    puzzleGate.classList.remove('hidden');
    unlockedContent.classList.add('hidden');
    congratsBanner.classList.add('hidden');
    renderJigsawPuzzle(stop);
  } else {
    puzzleGate.classList.add('hidden');
    unlockedContent.classList.remove('hidden');

    // Show congrats banner only if this stop had a puzzle and wasn't skipped
    if (stop.puzzle && solvedPuzzles.has(stop.id) && !skippedPuzzles.has(stop.id)) {
      congratsBanner.classList.remove('hidden');
    } else {
      congratsBanner.classList.add('hidden');
    }

    updatePinAppearance(index, true);
    renderListView();
  }

  renderGallery(stop.images || [stop.image]);

  const sourceEl = document.getElementById('audio-source');
  const audioEl = document.getElementById('story-audio');
  if (!sourceEl.src.includes(stop.audio)) {
    audioEl.pause();
    sourceEl.src = stop.audio;
    audioEl.load();
  }

  const nextBtn = document.getElementById('btn-next-stop');
  const remainingCount = trailData.filter(s => !isStopCompleted(s)).length;
  nextBtn.innerText = remainingCount === 0 ? "Complete Trail 🎉" : "Next Mystery Stop ➔";

  map.panTo([stop.coords.lat, stop.coords.lng]);
  document.getElementById('story-drawer').classList.remove('hidden');
}

function updatePinAppearance(index, isDone) {
  const pinEl = markers[index]?.getElement();
  if (pinEl) {
    if (isDone) {
      pinEl.classList.add('discovered');
      pinEl.innerHTML = '<span>✓</span>';
    } else {
      pinEl.classList.remove('discovered');
      pinEl.innerHTML = '<span>?</span>';
    }
  }
}

// --- 3x3 Jigsaw Puzzle (Supports Finger Drag-and-Drop, Mouse Drag, and Tap-to-Swap) ---
function renderJigsawPuzzle(stop) {
  const promptEl = document.getElementById('puzzle-prompt');
  const workspace = document.getElementById('puzzle-workspace');

  promptEl.innerText = stop.puzzle.prompt;
  workspace.innerHTML = '';

  let order = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  do {
    order.sort(() => Math.random() - 0.5);
  } while (order.every((val, idx) => val === idx));

  let selectedTileIdx = null;
  let dragSourceIdx = null;
  let isSolvedLock = false;

  const grid = document.createElement('div');
  grid.className = 'jigsaw-grid';

  const swapPieces = (idxA, idxB) => {
    if (isSolvedLock || idxA === null || idxB === null || idxA === idxB) return;
    const temp = order[idxA];
    order[idxA] = order[idxB];
    order[idxB] = temp;
    selectedTileIdx = null;
    dragSourceIdx = null;
    drawTiles();

    if (order.every((val, idx) => val === idx)) {
      isSolvedLock = true;
      grid.classList.add('solved');
      // Pause 1.2s so the walker sees the seamless completed image before revealing the story
      setTimeout(() => {
        completeStopPuzzle(stop, false);
      }, 1200);
    }
  };

  const drawTiles = () => {
    grid.innerHTML = '';
    order.forEach((pieceId, currentPos) => {
      const tile = document.createElement('div');
      tile.className = `jigsaw-tile ${selectedTileIdx === currentPos ? 'selected' : ''}`;
      tile.dataset.pos = currentPos;
      tile.draggable = !isSolvedLock;

      const col = pieceId % 3;
      const row = Math.floor(pieceId / 3);
      tile.style.backgroundImage = `url('${stop.puzzle.image}')`;
      tile.style.backgroundPosition = `${col * 50}% ${row * 50}%`;

      // 1. Tap-to-Swap support
      tile.addEventListener('click', () => {
        if (isSolvedLock) return;
        if (selectedTileIdx === null) {
          selectedTileIdx = currentPos;
          drawTiles();
        } else if (selectedTileIdx === currentPos) {
          selectedTileIdx = null;
          drawTiles();
        } else {
          swapPieces(selectedTileIdx, currentPos);
        }
      });

      // 2. Desktop Mouse Drag-and-Drop support
      tile.addEventListener('dragstart', () => {
        if (isSolvedLock) return;
        dragSourceIdx = currentPos;
        tile.classList.add('dragging');
      });

      tile.addEventListener('dragover', (e) => {
        if (isSolvedLock) return;
        e.preventDefault();
        tile.classList.add('drop-target');
      });

      tile.addEventListener('dragleave', () => {
        tile.classList.remove('drop-target');
      });

      tile.addEventListener('drop', (e) => {
        e.preventDefault();
        tile.classList.remove('drop-target');
        swapPieces(dragSourceIdx, currentPos);
      });

      tile.addEventListener('dragend', () => {
        tile.classList.remove('dragging');
      });

      // 3. Mobile Finger Touch Drag-and-Drop support
      tile.addEventListener('touchstart', () => {
        if (isSolvedLock) return;
        dragSourceIdx = currentPos;
        tile.classList.add('dragging');
      }, { passive: true });

      tile.addEventListener('touchmove', (e) => {
        if (isSolvedLock || dragSourceIdx === null) return;
        const touch = e.touches[0];
        const targetEl = document.elementFromPoint(touch.clientX, touch.clientY);
        grid.querySelectorAll('.jigsaw-tile').forEach(t => t.classList.remove('drop-target'));
        if (targetEl && targetEl.classList.contains('jigsaw-tile') && targetEl !== tile) {
          targetEl.classList.add('drop-target');
        }
      }, { passive: true });

      tile.addEventListener('touchend', (e) => {
        tile.classList.remove('dragging');
        grid.querySelectorAll('.jigsaw-tile').forEach(t => t.classList.remove('drop-target'));
        if (isSolvedLock || dragSourceIdx === null) return;

        const touch = e.changedTouches[0];
        const targetEl = document.elementFromPoint(touch.clientX, touch.clientY);
        if (targetEl && targetEl.classList.contains('jigsaw-tile')) {
          const dropPos = parseInt(targetEl.dataset.pos, 10);
          if (!isNaN(dropPos) && dropPos !== dragSourceIdx) {
            swapPieces(dragSourceIdx, dropPos);
            return;
          }
        }
        dragSourceIdx = null;
      });

      grid.appendChild(tile);
    });
  };

  drawTiles();
  workspace.appendChild(grid);
}

function completeStopPuzzle(stop, wasSkipped = false) {
  solvedPuzzles.add(stop.id);
  if (wasSkipped) {
    skippedPuzzles.add(stop.id);
  } else {
    skippedPuzzles.delete(stop.id);
  }
  saveQuestProgress();
  updatePinAppearance(currentStopIndex, true);
  renderListView();

  const remainingCount = trailData.filter(s => !isStopCompleted(s)).length;
  document.getElementById('btn-next-stop').innerText = remainingCount === 0 ? "Complete Trail 🎉" : "Next Mystery Stop ➔";

  document.getElementById('story-stop-num').innerText = `MYSTERY LOCATION • UNLOCKED`;
  document.getElementById('puzzle-gate').classList.add('hidden');
  document.getElementById('unlocked-story-content').classList.remove('hidden');

  const congratsBanner = document.getElementById('puzzle-congrats-banner');
  if (!wasSkipped) {
    congratsBanner.classList.remove('hidden');
  } else {
    congratsBanner.classList.add('hidden');
  }
}

// --- Smart Next Unvisited Stop Finder ---
function getNextUnvisitedStopIndex() {
  const total = trailData.length;
  for (let offset = 1; offset <= total; offset++) {
    const candidateIndex = (currentStopIndex + offset) % total;
    if (!isStopCompleted(trailData[candidateIndex])) {
      return candidateIndex;
    }
  }
  return -1;
}

// --- Reset Trail Progress ---
function resetAllProgress() {
  localStorage.removeItem('houghton_discovered');
  localStorage.removeItem('houghton_solved');
  localStorage.removeItem('houghton_skipped');
  discoveredStops.clear();
  solvedPuzzles.clear();
  skippedPuzzles.clear();

  const audioEl = document.getElementById('story-audio');
  audioEl.pause();
  audioEl.currentTime = 0;

  document.getElementById('story-drawer').classList.add('hidden');
  document.getElementById('mini-audio-bar').classList.add('hidden');
  document.getElementById('completion-modal').classList.add('hidden');
  document.getElementById('reset-modal').classList.add('hidden');
  document.getElementById('welcome-sheet').classList.remove('hidden', 'minimized');

  renderMarkers();
  renderListView();
}

// --- Gallery & Lightbox ---
function renderGallery(images) {
  const carousel = document.getElementById('gallery-carousel');
  const dotsContainer = document.getElementById('gallery-dots');
  const prevBtn = document.getElementById('btn-gallery-prev');
  const nextBtn = document.getElementById('btn-gallery-next');

  carousel.innerHTML = '';
  dotsContainer.innerHTML = '';

  const hasMultiple = images.length > 1;
  prevBtn.classList.toggle('hidden', !hasMultiple);
  nextBtn.classList.toggle('hidden', !hasMultiple);

  images.forEach((imgUrl, i) => {
    const img = document.createElement('img');
    img.src = imgUrl;
    img.className = 'gallery-item';
    img.alt = 'Historic photo';
    img.addEventListener('click', () => openLightbox(imgUrl));
    carousel.appendChild(img);

    if (hasMultiple) {
      const dot = document.createElement('span');
      dot.className = `dot ${i === 0 ? 'active' : ''}`;
      dot.addEventListener('click', () => {
        carousel.scrollTo({ left: i * carousel.offsetWidth, behavior: 'smooth' });
      });
      dotsContainer.appendChild(dot);
    }
  });

  carousel.onscroll = () => {
    const activeIndex = Math.round(carousel.scrollLeft / carousel.offsetWidth);
    dotsContainer.querySelectorAll('.dot').forEach((dot, idx) => {
      dot.classList.toggle('active', idx === activeIndex);
    });
  };
}

function openLightbox(url) {
  const modal = document.getElementById('image-lightbox');
  const img = document.getElementById('lightbox-img');
  img.src = url;
  img.classList.remove('zoomed');
  modal.classList.remove('hidden');

  img.onclick = (e) => {
    e.stopPropagation();
    img.classList.toggle('zoomed');
  };
}

function closeLightbox() {
  document.getElementById('image-lightbox').classList.add('hidden');
}

function closeStoryDrawer() {
  const audioEl = document.getElementById('story-audio');
  const miniBar = document.getElementById('mini-audio-bar');

  if (!audioEl.paused && audioEl.currentTime > 0 && !audioEl.ended) {
    document.getElementById('mini-title').innerText = trailData[currentStopIndex].title;
    miniBar.classList.remove('hidden');
  } else {
    miniBar.classList.add('hidden');
  }

  document.getElementById('story-drawer').classList.add('hidden');
}

// --- Geolocation ---
function startLocationTracking() {
  if (isTrackingLocation || !navigator.geolocation) return;
  isTrackingLocation = true;

  const userIcon = L.divIcon({
    className: 'user-gps-dot',
    iconSize: [16, 16],
    iconAnchor: [8, 8]
  });

  navigator.geolocation.watchPosition(
    (pos) => {
      userCoords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      if (!userMarker) {
        userMarker = L.marker([userCoords.lat, userCoords.lng], { icon: userIcon }).addTo(map);
      } else {
        userMarker.setLatLng([userCoords.lat, userCoords.lng]);
      }
      renderListView();
    },
    (err) => console.warn("Location unavailable:", err.message),
    { enableHighAccuracy: true }
  );
}

function calculateDistance(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
            Math.sin(dLon/2) * Math.sin(dLon/2);
  return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a)));
}

// --- Bind Events ---
function bindUIEvents() {
  const toggleWelcomeCard = () => {
    const sheet = document.getElementById('welcome-sheet');
    sheet.classList.remove('hidden');
    sheet.classList.toggle('minimized');
  };

  document.getElementById('welcome-handle').addEventListener('click', toggleWelcomeCard);
  document.getElementById('welcome-header-toggle').addEventListener('click', toggleWelcomeCard);

  document.getElementById('btn-start-trail').addEventListener('click', () => {
    document.getElementById('welcome-sheet').classList.add('minimized');
    startLocationTracking();
    if (trailData.length > 0) openStoryDrawer(0);
  });

  document.getElementById('btn-close-drawer').addEventListener('click', closeStoryDrawer);

  document.getElementById('btn-skip-puzzle').addEventListener('click', () => {
    completeStopPuzzle(trailData[currentStopIndex], true);
  });

  document.getElementById('btn-next-stop').addEventListener('click', () => {
    const nextUnvisitedIndex = getNextUnvisitedStopIndex();
    if (nextUnvisitedIndex === -1) {
      closeStoryDrawer();
      document.getElementById('completion-modal').classList.remove('hidden');
    } else {
      openStoryDrawer(nextUnvisitedIndex);
    }
  });

  // Reset Button & Confirmation Modal
  document.getElementById('btn-reset-prompt').addEventListener('click', () => {
    document.getElementById('reset-modal').classList.remove('hidden');
  });

  document.getElementById('btn-cancel-reset').addEventListener('click', () => {
    document.getElementById('reset-modal').classList.add('hidden');
  });

  document.getElementById('btn-confirm-reset').addEventListener('click', resetAllProgress);

  // Gallery Navigation
  document.getElementById('btn-gallery-prev').addEventListener('click', () => {
    const carousel = document.getElementById('gallery-carousel');
    carousel.scrollBy({ left: -carousel.offsetWidth, behavior: 'smooth' });
  });

  document.getElementById('btn-gallery-next').addEventListener('click', () => {
    const carousel = document.getElementById('gallery-carousel');
    carousel.scrollBy({ left: carousel.offsetWidth, behavior: 'smooth' });
  });

  document.getElementById('btn-close-lightbox').addEventListener('click', closeLightbox);
  document.getElementById('image-lightbox').addEventListener('click', (e) => {
    if (e.target.id === 'image-lightbox') closeLightbox();
  });

  // Mini Audio Player
  document.getElementById('mini-player-expand').addEventListener('click', () => openStoryDrawer(currentStopIndex));
  document.getElementById('btn-mini-play').addEventListener('click', (e) => {
    e.stopPropagation();
    const audioEl = document.getElementById('story-audio');
    const playBtn = document.getElementById('btn-mini-play');
    if (audioEl.paused) {
      audioEl.play();
      playBtn.innerText = "❚❚";
    } else {
      audioEl.pause();
      playBtn.innerText = "▶";
    }
  });

  document.getElementById('btn-mini-close').addEventListener('click', (e) => {
    e.stopPropagation();
    const audioEl = document.getElementById('story-audio');
    audioEl.pause();
    audioEl.currentTime = 0;
    document.getElementById('mini-audio-bar').classList.add('hidden');
  });

  document.getElementById('story-audio').addEventListener('ended', () => {
    document.getElementById('mini-audio-bar').classList.add('hidden');
  });

  document.getElementById('btn-restart').addEventListener('click', () => {
    document.getElementById('completion-modal').classList.add('hidden');
    if (markers.length > 0) {
      const group = L.featureGroup(markers);
      map.fitBounds(group.getBounds(), { padding: [50, 50], maxZoom: 16 });
    }
  });

  document.getElementById('btn-map-view').addEventListener('click', () => switchView('map'));
  document.getElementById('btn-list-view').addEventListener('click', () => switchView('list'));

  document.getElementById('btn-recenter').addEventListener('click', () => {
    if (!isTrackingLocation) startLocationTracking();
    if (userCoords) {
      map.setView([userCoords.lat, userCoords.lng], 17);
    } else if (markers.length > 0) {
      const group = L.featureGroup(markers);
      map.fitBounds(group.getBounds(), { padding: [50, 50], maxZoom: 16 });
    }
  });
}

function switchView(view) {
  const mapBtn = document.getElementById('btn-map-view');
  const listBtn = document.getElementById('btn-list-view');
  const listView = document.getElementById('list-view');

  if (view === 'map') {
    mapBtn.classList.add('active');
    listBtn.classList.remove('active');
    listView.classList.add('hidden');
  } else {
    listBtn.classList.add('active');
    mapBtn.classList.remove('active');
    listView.classList.remove('hidden');
  }
}

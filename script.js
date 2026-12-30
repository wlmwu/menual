"use strict";

const DEFAULT_MODEL = "gemini-flash-latest";
const FALLBACK_MODEL = "gemini-flash-lite-latest";
const DEFAULT_MODEL_CHOICE = "lite";
const API_KEY_STORAGE_KEY = "menuTranslator.geminiApiKey";
const API_KEY_HASH_PARAM = "key";
const MODEL_STORAGE_KEY = "menuTranslator.geminiModel";
const TARGET_LANGUAGE_STORAGE_KEY = "menuTranslator.targetLanguage";
const SWIPE_HINT_STORAGE_KEY = "menuTranslator.swipeHintSeen";
const SHARED_MENU_HASH_PREFIX = "#m=";
const SHARED_MENU_VERSION = 1;
const PHOTO_STORAGE_DB_NAME = "menual.photos";
const PHOTO_STORAGE_DB_VERSION = 1;
const PHOTO_STORAGE_STORE_NAME = "snapshots";
const PHOTO_STORAGE_RECORD_ID = "current";
const PHOTO_SESSION_STORAGE_KEY = "menual.photoSnapshot";
const PROCESSED_RESULTS_RECORD_ID = "processed-results";
const PROCESSED_RESULTS_SESSION_STORAGE_KEY = "menual.processedResults";
const CART_RECORD_ID = "cart";
const CART_SESSION_STORAGE_KEY = "menual.cart";
const PHOTO_STORAGE_SAVE_DELAY_MS = 100;
const PHOTO_STORAGE_TIMEOUT_MS = 1200;
const SHARECEIPT_URL = "https://wlmwu.github.io/shareceipt/";
const HANDOFF_READY = "menual:ready";
const HANDOFF_ORDER = "menual:order";
const HANDOFF_ACK = "menual:ack";
const HANDOFF_TIMEOUT_MS = 10000;
const LARGE_IMAGE_WARNING_BYTES = 2 * 1024 * 1024;
const INLINE_PAYLOAD_LIMIT_BYTES = 20 * 1024 * 1024;
const PAYLOAD_SAFETY_LIMIT_BYTES = 19 * 1024 * 1024;
const RESULT_SWIPE_THRESHOLD_PX = 78;
const RESULT_SWIPE_MAX_PX = 118;
const RESULT_SWIPE_INTENT_PX = 10;
const RESULT_SWIPE_AXIS_LOCK_RATIO = 0.75;
const SUPPORTED_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/heic",
  "image/heif",
]);

const TARGET_LANGUAGES = [
  {
    code: "zh-TW",
    label: "繁體中文",
    promptValue: "Traditional Chinese (Taiwan)",
  },
  {
    code: "en",
    label: "English",
    promptValue: "English",
  },
  {
    code: "zh-CN",
    label: "简体中文",
    promptValue: "Simplified Chinese",
  },
  {
    code: "ja",
    label: "日本語",
    promptValue: "Japanese",
  },
  {
    code: "ko",
    label: "한국어",
    promptValue: "Korean",
  },
  {
    code: "th",
    label: "ไทย",
    promptValue: "Thai",
  },
  {
    code: "vi",
    label: "Tiếng Việt",
    promptValue: "Vietnamese",
  },
  {
    code: "es",
    label: "Español",
    promptValue: "Spanish",
  },
  {
    code: "fr",
    label: "Français",
    promptValue: "French",
  },
  {
    code: "de",
    label: "Deutsch",
    promptValue: "German",
  },
  {
    code: "it",
    label: "Italiano",
    promptValue: "Italian",
  },
  {
    code: "pt",
    label: "Português",
    promptValue: "Portuguese",
  },
];

const TARGET_LANGUAGE_BY_CODE = Object.fromEntries(TARGET_LANGUAGES.map((language) => [language.code, language]));

const GEMINI_MODELS = {
  flash: {
    label: "Flash",
    apiModel: DEFAULT_MODEL,
    hint: "More detailed",
  },
  lite: {
    label: "Lite",
    apiModel: FALLBACK_MODEL,
    hint: "Quicker       ",
  },
};

const RESTORABLE_RESULT_STATUSES = new Set(["done", "error"]);

const MENU_SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          translatedText: {
            type: "string",
            description: "The menu item translated into the requested target language.",
          },
          originalText: {
            type: "string",
            description: "The original visible menu item text from the image.",
          },
          price: {
            type: "string",
            description: "The visible price copied exactly from the menu, or an empty string.",
          },
          priceDisplay: {
            type: "string",
            description: "The price rewritten to be readable in the target language: words inside it translated and non-Western numerals rewritten as digits, everything else left as the menu has it. Equal to price when there is nothing to translate or rewrite. Empty only when price is empty.",
          },
          priceAmount: {
            type: ["number", "null"],
            description: "The price as a plain number, with the menu's own decimal convention resolved. Null when the row has no price or offers several prices such as size variants.",
          },
          note: {
            type: "string",
            description: "Note in the target language only for OCR, visibility, or extraction uncertainty.",
          },
        },
        required: ["translatedText", "originalText", "price", "priceDisplay", "priceAmount", "note"],
      },
    },
    currency: {
      type: "string",
      description: "ISO 4217 code for the menu's currency, e.g., JPY, EUR, TWD. Empty string if it is cannot be determined.",
    },
    locale: {
      type: "string",
      description: "BCP 47 tag for where this menu is from, e.g., ja-JP, de-DE, zh-TW. Used to format amounts the way that place writes them. Empty string if it cannot be determined.",
    },
  },
  required: ["items", "currency", "locale"],
};

const state = {
  files: [],
  results: [],
  cart: [],
  activeImageId: "",
  modalResolver: null,
  imageViewer: {
    entryId: "",
    openToken: 0,
    originalViewportContent: "",
    fitZoom: 1,
    zoom: 1,
    panX: 0,
    panY: 0,
    naturalWidth: 0,
    naturalHeight: 0,
    isDragging: false,
    pointerId: null,
    lastPointerX: 0,
    lastPointerY: 0,
    suppressClickUntil: 0,
    transitionTimer: 0,
    tapPointerId: null,
    tapStartX: 0,
    tapStartY: 0,
    tapMoved: false,
  },
  copyResetTimer: 0,
  orderCopyResetTimer: 0,
  shareResetTimer: 0,
  photoSaveTimer: 0,
  photoSavePromise: Promise.resolve(),
  activeSwipe: null,
  swipeHintShown: false,
  swipeHintObserver: null,
  renderedResultsKey: "",
  renderedResultsRef: null,
  isSharedMode: false,
  shareUrl: "",
  shareSourceIds: [],
  shareSourceRefs: [],
  shareUrlPromise: null,
  shareBuildToken: 0,
  lastPayloadEstimate: 0,
  isBusy: false,
  isRestoringPhotos: false,
  photoSaveFailed: false,
};

let photoStorageDbPromise = null;
const photoDataUrlCache = new WeakMap();
const photoDataUrlPromiseCache = new WeakMap();
const photoBytesCache = new WeakMap();

const elements = {
  form: document.querySelector("#translator-form"),
  apiKey: document.querySelector("#api-key"),
  apiKeyButton: document.querySelector("#api-key-button"),
  apiKeyState: document.querySelector("#api-key-state"),
  apiKeyCheck: document.querySelector("#api-key-check"),
  newMenuButton: document.querySelector("#new-menu-button"),
  targetLanguage: document.querySelector("#target-language"),
  imageInput: document.querySelector("#image-input"),
  uploadSurface: document.querySelector("#upload-surface"),
  payloadMeter: document.querySelector("#payload-meter"),
  photoMetaRow: document.querySelector(".photo-meta-row"),
  analyzeButton: document.querySelector("#analyze-button"),
  clearButton: document.querySelector("#clear-button"),
  compressAllButton: document.querySelector("#compress-all-button"),
  fileList: document.querySelector("#file-list"),
  oversizePanel: document.querySelector("#oversize-panel"),
  oversizeMessage: document.querySelector("#oversize-message"),
  batchButton: document.querySelector("#batch-button"),
  compressButton: document.querySelector("#compress-button"),
  removeModeButton: document.querySelector("#remove-mode-button"),
  statusMessage: document.querySelector("#status-message"),
  progressBar: document.querySelector("#progress-bar"),
  progressFill: document.querySelector("#progress-fill"),
  resultsTabsRow: document.querySelector("#results-tabs-row"),
  resultsTabs: document.querySelector("#results-tabs"),
  shareButton: document.querySelector("#share-button"),
  resultsList: document.querySelector("#results-list"),
  resultsSection: document.querySelector("#results-section"),
  copyButton: document.querySelector("#copy-button"),
  noteOverlay: document.querySelector("#note-overlay"),
  noteCloseButton: document.querySelector("#note-close-button"),
  noteText: document.querySelector("#note-text"),
  orderBar: document.querySelector("#order-bar"),
  orderBarButton: document.querySelector("#order-bar-button"),
  orderBarIcon: document.querySelector("#order-bar-icon"),
  orderBarCount: document.querySelector("#order-bar-count"),
  orderBarSwipeIcon: document.querySelector("#order-bar-swipe-icon"),
  orderBarHintSuffix: document.querySelector("#order-bar-hint-suffix"),
  orderBarHintCartIcon: document.querySelector("#order-bar-hint-cart-icon"),
  orderModal: document.querySelector("#order-modal"),
  orderModalClose: document.querySelector("#order-modal-close"),
  orderModalCount: document.querySelector("#order-modal-count"),
  orderCopyButton: document.querySelector("#order-copy-button"),
  orderList: document.querySelector("#order-list"),
  orderTotalRow: document.querySelector("#order-total-row"),
  orderTotalAmount: document.querySelector("#order-total-amount"),
  splitBillButton: document.querySelector("#split-bill-button"),
  appModal: document.querySelector("#app-modal"),
  appModalClose: document.querySelector("#app-modal-close"),
  appModalBody: document.querySelector("#app-modal-body"),
  appModalActions: document.querySelector("#app-modal-actions"),
  appModalCancel: document.querySelector("#app-modal-cancel"),
  appModalConfirm: document.querySelector("#app-modal-confirm"),
  imageViewerModal: document.querySelector("#image-viewer-modal"),
  imageViewerPanel: document.querySelector(".image-viewer-panel"),
  imageViewerClose: document.querySelector("#image-viewer-close"),
  imageViewerViewport: document.querySelector("#image-viewer-viewport"),
  imageViewerLayer: document.querySelector("#image-viewer-layer"),
  imageViewerImg: document.querySelector("#image-viewer-img"),
  viewportMeta: document.querySelector('meta[name="viewport"]'),
  keyModal: document.querySelector("#key-modal"),
  keyModalClose: document.querySelector("#key-modal-close"),
  keyModalInput: document.querySelector("#key-modal-input"),
  keyModalClear: document.querySelector("#key-modal-clear"),
  modelChoiceHint: document.querySelector("#model-choice-hint"),
  modelChoiceField: document.querySelector("#model-choice-field"),
  modelInputs: Array.from(document.querySelectorAll("input[name='geminiModel']")),
};

init();

async function init() {
  populateLanguageSelect();
  elements.apiKey.value = getInitialApiKey();
  updateApiKeyState();
  attachEvents();

  if (hasSharedMenuHash()) {
    await loadSharedMenuFromHash({ fromHashChange: false });
    return;
  }

  renderFiles();
  renderResults();
  renderCart();
  updateOversizePanel();
  restoreUploadedPhotos();
}

function populateLanguageSelect() {
  const fragment = document.createDocumentFragment();

  TARGET_LANGUAGES.forEach((config) => {
    const option = document.createElement("option");
    option.value = config.code;
    option.textContent = config.label;
    fragment.append(option);
  });

  elements.targetLanguage.append(fragment);
  elements.targetLanguage.value = getSelectedTargetLanguage();
}

function preventDoubleTapZoom() {
  let lastTouchEnd = 0;

  document.addEventListener(
    "touchend",
    (event) => {
      if (event.touches.length > 0) {
        return;
      }

      const now = Date.now();

      if (now - lastTouchEnd <= 300) {
        event.preventDefault();
      }

      lastTouchEnd = now;
    },
    { passive: false },
  );
}

function attachEvents() {
  preventDoubleTapZoom();

  elements.apiKeyButton.addEventListener("click", openKeyModal);
  elements.newMenuButton.addEventListener("click", exitSharedMode);
  elements.shareButton.addEventListener("click", handleShareClick);
  elements.keyModalClose.addEventListener("click", closeKeyModal);
  elements.keyModal.addEventListener("click", (event) => {
    if (event.target === elements.keyModal) {
      closeKeyModal();
    }
  });
  elements.keyModalInput.addEventListener("input", syncApiKeyFromModalInput);
  elements.keyModalInput.addEventListener("pointerdown", selectKeyModalInputOnPointer);
  elements.keyModalClear.addEventListener("click", clearApiKeyFromModal);
  elements.modelChoiceField.addEventListener("click", toggleKeyModalModelChoice);
  window.addEventListener("hashchange", handleHashChange);
  elements.imageInput.addEventListener("change", (event) => {
    addFiles(Array.from(event.target.files || []));
    elements.imageInput.value = "";
  });

  elements.uploadSurface.addEventListener("dragover", (event) => {
    event.preventDefault();
    elements.uploadSurface.classList.add("drag-over");
  });

  elements.uploadSurface.addEventListener("dragleave", (event) => {
    if (elements.uploadSurface.contains(event.relatedTarget)) {
      return;
    }

    elements.uploadSurface.classList.remove("drag-over");
  });

  elements.uploadSurface.addEventListener("drop", (event) => {
    event.preventDefault();
    elements.uploadSurface.classList.remove("drag-over");
    addFiles(Array.from(event.dataTransfer.files || []));
  });

  elements.form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (state.isSharedMode || state.isBusy) {
      return;
    }

    if (state.files.length === 0) {
      elements.imageInput.click();
      return;
    }

    if (!hasApiKey()) {
      promptForApiKey();
      return;
    }

    const entriesToTranslate = getMainTranslateEntries(state.files);

    if (entriesToTranslate.length === 0) {
      await showNothingToTranslateAlert();
      return;
    }

    const entriesToCompress = await maybeSuggestCompression(entriesToTranslate);
    analyzeImages({ entries: entriesToTranslate, entriesToCompress });
  });

  elements.clearButton.addEventListener("click", () => {
    if (state.isSharedMode) {
      return;
    }

    revokePreviewUrls(state.files);
    state.files = [];
    state.results = [];
    state.cart = [];
    state.activeImageId = "";
    setStatus("Images cleared.");
    clearUploadedPhotoSnapshot();
    renderFiles();
    renderResults();
    renderCart();
    updateOversizePanel();
  });

  elements.batchButton.addEventListener("click", async () => {
    if (!hasApiKey()) {
      promptForApiKey();
      return;
    }

    const entriesToTranslate = getMainTranslateEntries(state.files);
    const safeEntries = entriesToTranslate.filter((entry) => !isEntryOversized(entry));

    if (safeEntries.length === 0) {
      if (entriesToTranslate.length === 0) {
        const message = getNothingToTranslateMessage();
        setStatus(message, "error");
        await showNothingToTranslateAlert();
        return;
      }

      const message = "No safe images are available. Compress or remove oversized images first.";
      setStatus(message, "error");
      await showAppAlert("No safe images", message);
      return;
    }

    analyzeImages({ entries: safeEntries });
  });

  elements.compressAllButton.addEventListener("click", () => {
    compressUploadedImages(state.files);
  });

  elements.compressButton.addEventListener("click", () => {
    compressUploadedImages(state.files);
  });

  elements.removeModeButton.addEventListener("click", () => {
    setStatus("Remove one or more images, then run Analyze again.");
    elements.fileList.focus();
  });

  elements.targetLanguage.addEventListener("change", () => {
    setSelectedTargetLanguage(elements.targetLanguage.value);
  });
  elements.copyButton.addEventListener("click", copyResultsText);
  window.addEventListener("pagehide", flushUploadedPhotosBeforeUnload);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      flushUploadedPhotosBeforeUnload();
    }
  });
  elements.orderBarButton.addEventListener("click", openOrderModal);
  elements.orderModalClose.addEventListener("click", closeOrderModal);
  elements.orderCopyButton.addEventListener("click", copyOrderText);
  elements.splitBillButton.addEventListener("click", sendOrderToShareceipt);
  elements.orderModal.addEventListener("click", (event) => {
    if (event.target === elements.orderModal) {
      closeOrderModal();
    }
  });
  elements.noteCloseButton.addEventListener("click", closeNote);
  elements.noteOverlay.addEventListener("click", (event) => {
    if (event.target === elements.noteOverlay) {
      closeNote();
    }
  });

  elements.appModalClose.addEventListener("click", () => closeAppModal(false));
  elements.appModalCancel.addEventListener("click", () => closeAppModal(false));
  elements.appModalConfirm.addEventListener("click", () => closeAppModal(true));
  elements.appModal.addEventListener("click", (event) => {
    if (event.target === elements.appModal) {
      closeAppModal(false);
    }
  });

  elements.imageViewerClose.addEventListener("click", closeImageViewer);
  elements.imageViewerModal.addEventListener("click", (event) => {
    if (event.target === elements.imageViewerModal) {
      closeImageViewer();
    }
  });
  elements.imageViewerViewport.addEventListener("click", (event) => {
    if (!hasFinePointer()) {
      return;
    }

    toggleImageViewerZoom(event);
  });
  elements.imageViewerViewport.addEventListener("mousemove", updateImageViewerPanFromMouse);
  elements.imageViewerViewport.addEventListener("pointerdown", startImageViewerDrag);
  elements.imageViewerViewport.addEventListener("pointermove", moveImageViewerDrag);
  elements.imageViewerViewport.addEventListener("pointerup", endImageViewerDrag);
  elements.imageViewerViewport.addEventListener("pointercancel", endImageViewerDrag);
  window.addEventListener("orientationchange", handleImageViewerOrientationChange);
  window.addEventListener("resize", updateResultTabsOverflowState);
  elements.resultsTabs.addEventListener("scroll", updateResultTabsOverflowState, { passive: true });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !elements.noteOverlay.hidden) {
      closeNote();
    }

    if (event.key === "Escape" && !elements.appModal.hidden) {
      closeAppModal(false);
    }

    if (event.key === "Escape" && !elements.orderModal.hidden) {
      closeOrderModal();
    }

    if (event.key === "Escape" && !elements.keyModal.hidden) {
      closeKeyModal();
    }

    if (event.key === "Escape" && !elements.imageViewerModal.hidden) {
      closeImageViewer();
    }
  });
}

function addFiles(files) {
  if (state.isSharedMode) {
    return;
  }

  const accepted = [];
  const rejected = [];

  files.forEach((file) => {
    const type = getFileType(file);

    if (!SUPPORTED_TYPES.has(type)) {
      rejected.push(file.name);
      return;
    }

    accepted.push({
      id: createId(),
      file,
      name: file.name,
      type,
      originalSize: file.size,
      workingFile: file,
      previewUrl: URL.createObjectURL(file),
      status: "idle",
      results: [],
      error: "",
      shouldSuggestCompression: file.size >= LARGE_IMAGE_WARNING_BYTES,
      compressionSuggestionShown: false,
      wasCompressed: false,
    });
  });

  if (accepted.length > 0) {
    state.files.push(...accepted);
    if (!state.activeImageId) {
      state.activeImageId = accepted[0].id;
    }
    setStatus(`${accepted.length} image${accepted.length === 1 ? "" : "s"} added.`);
  }

  if (rejected.length > 0) {
    setStatus(`Unsupported file type: ${rejected.join(", ")}`, "error");
  }

  renderFiles();
  renderResults();
  renderCart();
  updateOversizePanel();
  saveUploadedPhotos();
}

function renderFiles() {
  if (state.isSharedMode) {
    elements.fileList.innerHTML = "";
    elements.fileList.hidden = true;
    elements.photoMetaRow.hidden = true;
    elements.uploadSurface.classList.remove("is-empty");
    return;
  }

  elements.fileList.innerHTML = "";
  elements.fileList.hidden = state.files.length === 0;
  elements.uploadSurface.classList.toggle("is-empty", state.files.length === 0);
  elements.photoMetaRow.hidden = state.files.length === 0;

  if (!state.files.some((entry) => entry.id === state.activeImageId)) {
    state.activeImageId = state.files[0]?.id || "";
  }

  const fragment = document.createDocumentFragment();

  state.files.forEach((entry) => {
    const item = document.createElement("li");
    item.className = `image-slide is-${entry.status}${entry.id === state.activeImageId ? " is-active" : ""}`;

    const tabButton = document.createElement("button");
    tabButton.type = "button";
    tabButton.className = "image-thumb-button";
    tabButton.setAttribute("role", "tab");
    tabButton.setAttribute("aria-selected", String(entry.id === state.activeImageId));
    tabButton.setAttribute("aria-controls", "results-list");
    tabButton.addEventListener("click", () => handleImageThumbClick(entry.id));

    const frame = document.createElement("span");
    frame.className = "image-thumb-frame";

    const image = document.createElement("img");
    image.src = entry.previewUrl;
    image.alt = entry.name;
    image.addEventListener("error", () => {
      frame.classList.add("is-broken");
    });

    const fallback = document.createElement("span");
    fallback.className = "image-thumb-fallback";
    fallback.textContent = "IMG";

    frame.append(image, fallback);

    tabButton.setAttribute("aria-label", `${entry.name}. ${getImageMeta(entry)}`);
    tabButton.append(frame);

    item.append(tabButton, createSlideDeleteButton(entry));

    const retryButton = createSlideRetryButton(entry);
    if (retryButton) {
      item.append(retryButton);
    }

    fragment.append(item);
  });

  if (state.files.length > 0) {
    fragment.append(createAddMoreTile());
  }

  elements.fileList.append(fragment);
  updatePayloadMeter();
  scrollActiveCarouselItemIntoView();
}

function createAddMoreTile() {
  const item = document.createElement("li");
  item.className = "image-slide add-more-slide";

  const button = document.createElement("button");
  button.type = "button";
  button.className = "add-more-button";
  button.setAttribute("aria-label", "Add more menu images");
  button.title = "Add more menu images";
  button.disabled = state.isBusy;
  button.addEventListener("click", () => {
    elements.imageInput.click();
  });

  const icon = document.createElement("span");
  icon.className = "material-symbols-outlined add-more-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = "add_a_photo";

  const label = document.createElement("span");
  label.className = "add-more-label";
  label.textContent = "Add photo";

  button.append(icon, label);
  item.append(button);
  return item;
}

function removeFile(id) {
  const removedEntry = state.files.find((entry) => entry.id === id);
  if (removedEntry?.previewUrl) {
    URL.revokeObjectURL(removedEntry.previewUrl);
  }

  state.files = state.files.filter((entry) => entry.id !== id);
  removeCartEntriesForImages([id]);
  if (state.activeImageId === id) {
    state.activeImageId = state.files[0]?.id || "";
  }
  updateFlatResults();
  setStatus("Image removed.");
  renderFiles();
  renderResults();
  renderCart();
  updateOversizePanel();
  saveUploadedPhotos();
  saveProcessedResults();
}

function createSlideDeleteButton(entry) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "slide-delete-button";
  button.setAttribute("aria-label", `Delete ${entry.name}`);
  button.title = `Delete ${entry.name}`;
  button.append(createIcon("fa-xmark"));
  button.disabled = state.isBusy;
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    removeFile(entry.id);
  });

  return button;
}

function createSlideRetryButton(entry) {
  if (!isRetryEntry(entry) && !isEntryOversized(entry)) {
    return null;
  }

  const button = document.createElement("button");
  button.type = "button";
  button.className = `slide-retry-button${entry.status === "error" ? " is-error" : ""}`;
  button.append(
    createIcon(isRetryEntry(entry) ? "fa-rotate-right" : "fa-magnifying-glass"),
    createActionLabel(isRetryEntry(entry) ? "Retry" : "Analyze"),
  );
  button.disabled = state.isBusy || entry.status === "processing" || isEntryOversized(entry);
  button.title = isEntryOversized(entry)
    ? "Compress this image first"
    : `${isRetryEntry(entry) ? "Retry" : "Analyze"} ${entry.name}`;
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    analyzeImage(entry.id);
  });

  return button;
}

function createIcon(iconClass) {
  const icon = document.createElement("i");
  icon.className = `fa-solid ${iconClass}`;
  icon.setAttribute("aria-hidden", "true");
  return icon;
}

function handleImageThumbClick(id) {
  if (state.activeImageId === id) {
    openImageViewer(id);
    return;
  }

  selectImage(id);
}

function createActionLabel(text) {
  const label = document.createElement("span");
  label.textContent = text;
  return label;
}

function analyzeImage(id) {
  const entry = state.files.find((fileEntry) => fileEntry.id === id);
  if (!entry || state.isBusy || entry.status === "processing" || isEntryOversized(entry)) {
    return;
  }

  state.activeImageId = id;
  analyzeImages({ entries: [entry] });
}

function selectImage(id) {
  state.activeImageId = id;
  renderFiles();
  renderResults();
  renderCart();
  scheduleUploadedPhotosSave();
}

function openImageViewer(id) {
  if (state.isSharedMode) {
    return;
  }

  const entry = state.files.find((fileEntry) => fileEntry.id === id);
  if (!entry) {
    return;
  }

  state.imageViewer.entryId = id;
  state.imageViewer.openToken += 1;
  const token = state.imageViewer.openToken;

  enableViewportUserZoom();
  elements.imageViewerImg.alt = entry.name;
  elements.imageViewerImg.src = entry.previewUrl;
  elements.imageViewerModal.hidden = false;
  elements.imageViewerClose.focus();

  const handleLoad = () => {
    if (state.imageViewer.openToken !== token) {
      return;
    }

    state.imageViewer.naturalWidth = elements.imageViewerImg.naturalWidth || 0;
    state.imageViewer.naturalHeight = elements.imageViewerImg.naturalHeight || 0;
    fitImageViewerToScreen();
    sizeImageViewerToFit();
  };

  elements.imageViewerImg.onload = handleLoad;

  if (elements.imageViewerImg.complete) {
    window.setTimeout(handleLoad, 0);
  }
}

function closeImageViewer() {
  state.imageViewer.isDragging = false;
  state.imageViewer.pointerId = null;
  elements.imageViewerViewport.classList.remove("is-zoomed");
  elements.imageViewerModal.hidden = true;
  disableViewportUserZoom();
}

function sizeImageViewerToFit() {
  const { naturalWidth, naturalHeight, fitZoom } = state.imageViewer;

  if (!naturalWidth || !naturalHeight || !elements.imageViewerPanel) {
    return;
  }

  const width = Math.max(1, Math.round(naturalWidth * fitZoom));
  const height = Math.max(1, Math.round(naturalHeight * fitZoom));

  elements.imageViewerPanel.style.width = `${width}px`;
  elements.imageViewerPanel.style.height = `${height}px`;
  elements.imageViewerViewport.style.width = "100%";
  elements.imageViewerViewport.style.height = "100%";
}

function getImageViewerViewportSize() {
  const rect = elements.imageViewerViewport.getBoundingClientRect();
  return {
    width: Math.max(1, rect.width),
    height: Math.max(1, rect.height),
  };
}

function clampImageViewerPan() {
  const { naturalWidth, naturalHeight, zoom } = state.imageViewer;
  const { width: viewportWidth, height: viewportHeight } = getImageViewerViewportSize();

  const scaledWidth = naturalWidth * zoom;
  const scaledHeight = naturalHeight * zoom;
  const maxPanX = Math.max(0, (scaledWidth - viewportWidth) / 2);
  const maxPanY = Math.max(0, (scaledHeight - viewportHeight) / 2);

  state.imageViewer.panX = Math.min(maxPanX, Math.max(-maxPanX, state.imageViewer.panX));
  state.imageViewer.panY = Math.min(maxPanY, Math.max(-maxPanY, state.imageViewer.panY));
}

function updateImageViewerTransform() {
  clampImageViewerPan();

  elements.imageViewerLayer.style.setProperty("--pan-x", `${state.imageViewer.panX}px`);
  elements.imageViewerLayer.style.setProperty("--pan-y", `${state.imageViewer.panY}px`);
  elements.imageViewerLayer.style.setProperty("--zoom", String(state.imageViewer.zoom));

  const isZoomed = state.imageViewer.zoom > state.imageViewer.fitZoom + 0.01;
  elements.imageViewerViewport.classList.toggle("is-zoomed", isZoomed);
}

function setImageViewerZoom(nextZoom) {
  const minZoom = state.imageViewer.fitZoom;
  const maxZoom = 6;
  state.imageViewer.zoom = Math.min(maxZoom, Math.max(minZoom, nextZoom));
  updateImageViewerTransform();
}

function getImageViewerAvailableSize() {
  const root = document.documentElement;
  const width = root.clientWidth || window.innerWidth || 1;
  const height = root.clientHeight || window.innerHeight || 1;

  const verticalGutter = Math.min(160, Math.max(72, Math.round(height * 0.18)));

  return {
    width: Math.max(1, width - 24),
    height: Math.max(1, height - verticalGutter),
  };
}

function fitImageViewerToScreen() {
  const { naturalWidth, naturalHeight } = state.imageViewer;

  if (!naturalWidth || !naturalHeight) {
    state.imageViewer.fitZoom = 1;
    state.imageViewer.zoom = 1;
    state.imageViewer.panX = 0;
    state.imageViewer.panY = 0;
    updateImageViewerTransform();
    return;
  }

  const { width: availableWidth, height: availableHeight } = getImageViewerAvailableSize();
  const scaleX = availableWidth / naturalWidth;
  const scaleY = availableHeight / naturalHeight;
  state.imageViewer.fitZoom = Math.min(1, scaleX, scaleY);
  state.imageViewer.zoom = state.imageViewer.fitZoom;
  state.imageViewer.panX = 0;
  state.imageViewer.panY = 0;
  updateImageViewerTransform();
}

function refitImageViewerAfterRotation() {
  const { naturalWidth, naturalHeight, fitZoom: previousFitZoom, zoom } = state.imageViewer;

  if (!naturalWidth || !naturalHeight) {
    return;
  }

  const { width: availableWidth, height: availableHeight } = getImageViewerAvailableSize();
  const nextFitZoom = Math.min(1, availableWidth / naturalWidth, availableHeight / naturalHeight);
  const zoomRatio = previousFitZoom > 0 ? zoom / previousFitZoom : 1;

  state.imageViewer.fitZoom = nextFitZoom;
  state.imageViewer.zoom = Math.min(6, Math.max(nextFitZoom, nextFitZoom * zoomRatio));

  const panScale = previousFitZoom > 0 ? nextFitZoom / previousFitZoom : 1;
  state.imageViewer.panX *= panScale;
  state.imageViewer.panY *= panScale;

  sizeImageViewerToFit();
  updateImageViewerTransform();
}

function handleImageViewerOrientationChange() {
  if (elements.imageViewerModal.hidden) {
    return;
  }

  window.setTimeout(() => {
    if (!elements.imageViewerModal.hidden) {
      refitImageViewerAfterRotation();
    }
  }, 250);
}

function toggleImageViewerZoom(event, { skipSuppress = false } = {}) {
  if (elements.imageViewerModal.hidden) {
    return;
  }

  if (!skipSuppress && Date.now() < state.imageViewer.suppressClickUntil) {
    return;
  }

  beginImageViewerTransition();

  const isZoomed = state.imageViewer.zoom > state.imageViewer.fitZoom + 0.01;

  if (isZoomed) {
    fitImageViewerToScreen();
    return;
  }

  const nextZoom = Math.min(6, state.imageViewer.fitZoom * 2);
  setImageViewerZoom(nextZoom);
  updateImageViewerPanFromEvent(event);
}

function beginImageViewerTransition() {
  elements.imageViewerViewport.classList.add("is-animating");

  if (state.imageViewer.transitionTimer) {
    window.clearTimeout(state.imageViewer.transitionTimer);
  }

  state.imageViewer.transitionTimer = window.setTimeout(() => {
    state.imageViewer.transitionTimer = 0;
    elements.imageViewerViewport.classList.remove("is-animating");
  }, 180);
}

function updateImageViewerPanFromMouse(event) {
  if (elements.imageViewerModal.hidden) {
    return;
  }

  if (state.imageViewer.isDragging) {
    return;
  }

  if (state.imageViewer.zoom <= state.imageViewer.fitZoom + 0.01) {
    return;
  }

  updateImageViewerPanFromEvent(event);
}

function startImageViewerDrag(event) {
  if (elements.imageViewerModal.hidden) {
    return;
  }

  if (event.pointerType === "mouse") {
    return;
  }

  state.imageViewer.tapPointerId = event.pointerId;
  state.imageViewer.tapStartX = event.clientX;
  state.imageViewer.tapStartY = event.clientY;
  state.imageViewer.tapMoved = false;

  if (state.imageViewer.zoom > state.imageViewer.fitZoom + 0.01) {
    state.imageViewer.isDragging = true;
    state.imageViewer.pointerId = event.pointerId;
    state.imageViewer.lastPointerX = event.clientX;
    state.imageViewer.lastPointerY = event.clientY;
    elements.imageViewerViewport.setPointerCapture(event.pointerId);
  }
}

function moveImageViewerDrag(event) {
  if (state.imageViewer.tapPointerId === event.pointerId) {
    const moveX = event.clientX - state.imageViewer.tapStartX;
    const moveY = event.clientY - state.imageViewer.tapStartY;
    if (Math.abs(moveX) + Math.abs(moveY) > 12) {
      state.imageViewer.tapMoved = true;
      state.imageViewer.suppressClickUntil = Date.now() + 600;
    }
  }

  if (!state.imageViewer.isDragging || state.imageViewer.pointerId !== event.pointerId) {
    return;
  }

  const deltaX = event.clientX - state.imageViewer.lastPointerX;
  const deltaY = event.clientY - state.imageViewer.lastPointerY;
  state.imageViewer.lastPointerX = event.clientX;
  state.imageViewer.lastPointerY = event.clientY;

  state.imageViewer.panX += deltaX;
  state.imageViewer.panY += deltaY;
  updateImageViewerTransform();
}

function endImageViewerDrag(event) {
  if (state.imageViewer.tapPointerId === event.pointerId) {
    state.imageViewer.tapPointerId = null;
    state.imageViewer.tapMoved = false;
  }

  if (state.imageViewer.pointerId === event.pointerId) {
    state.imageViewer.isDragging = false;
    state.imageViewer.pointerId = null;
  }
}

function updateImageViewerPanFromEvent(event) {
  const rect = elements.imageViewerViewport.getBoundingClientRect();
  const x = (event.clientX - rect.left) / Math.max(1, rect.width);
  const y = (event.clientY - rect.top) / Math.max(1, rect.height);

  const normalizedX = clampWithEdgeSnap(x);
  const normalizedY = clampWithEdgeSnap(y);

  const { naturalWidth, naturalHeight, zoom } = state.imageViewer;
  const { width: viewportWidth, height: viewportHeight } = getImageViewerViewportSize();
  const scaledWidth = naturalWidth * zoom;
  const scaledHeight = naturalHeight * zoom;
  const maxPanX = Math.max(0, (scaledWidth - viewportWidth) / 2);
  const maxPanY = Math.max(0, (scaledHeight - viewportHeight) / 2);

  state.imageViewer.panX = (0.5 - normalizedX) * 2 * maxPanX;
  state.imageViewer.panY = (0.5 - normalizedY) * 2 * maxPanY;
  updateImageViewerTransform();
}

function clampWithEdgeSnap(value) {
  const v = Math.min(1, Math.max(0, value));
  const edge = 0.1;
  if (v <= edge) {
    return 0;
  }
  if (v >= 1 - edge) {
    return 1;
  }
  return (v - edge) / (1 - edge * 2);
}

function enableViewportUserZoom() {
  if (!elements.viewportMeta) {
    return;
  }

  if (!state.imageViewer.originalViewportContent) {
    state.imageViewer.originalViewportContent = elements.viewportMeta.getAttribute("content") || "";
  }

  elements.viewportMeta.setAttribute("content", "width=device-width, initial-scale=1, viewport-fit=cover, maximum-scale=5, user-scalable=yes");
}

function disableViewportUserZoom() {
  if (!elements.viewportMeta) {
    return;
  }

  if (!state.imageViewer.originalViewportContent) {
    return;
  }

  elements.viewportMeta.setAttribute("content", state.imageViewer.originalViewportContent);
}

function getActiveEntry() {
  return state.files.find((entry) => entry.id === state.activeImageId) || null;
}

function hasAnyResults() {
  return state.files.some((entry) => entry.results.length > 0);
}

function isRetryEntry(entry) {
  return entry.status === "done" || entry.status === "error";
}

function getMainTranslateEntries(entries) {
  return entries.filter((entry) => entry.status !== "done");
}

function updateFlatResults() {
  state.results = state.files.flatMap((entry) => entry.results);
}

function replaceEntries(updatedEntries) {
  const updatedById = new Map(updatedEntries.map((entry) => [entry.id, entry]));
  state.files = state.files.map((entry) => updatedById.get(entry.id) || entry);
  scheduleUploadedPhotosSave();
}

async function restoreUploadedPhotos() {
  state.isRestoringPhotos = true;

  try {
    const snapshots = await readUploadedPhotoSnapshots();
    let snapshot = null;
    let restoredFiles = [];

    if (state.files.length > 0) {
      return;
    }

    for (const candidate of snapshots) {
      if (!candidate || !Array.isArray(candidate.files) || candidate.files.length === 0) {
        continue;
      }

      const candidateFiles = candidate.files.map(restoreUploadedPhotoEntry).filter(Boolean);

      if (candidateFiles.length > 0) {
        snapshot = candidate;
        restoredFiles = candidateFiles;
        break;
      }
    }

    if (restoredFiles.length === 0) {
      return;
    }

    state.files = restoredFiles;
    state.results = [];
    state.cart = [];
    state.activeImageId = restoredFiles.some((entry) => entry.id === snapshot.activeImageId)
      ? snapshot.activeImageId
      : restoredFiles[0].id;

    await restoreProcessedResultsIntoFiles(restoredFiles);
    await restoreCartIntoState(restoredFiles);
    updateFlatResults();
    renderFiles();
    renderResults();
    renderCart();
    updateOversizePanel();
    const restoredResultCount = state.results.length;
    const imageText = `${restoredFiles.length} image${restoredFiles.length === 1 ? "" : "s"}`;
    const resultText = `${restoredResultCount} item${restoredResultCount === 1 ? "" : "s"}`;
    setStatus(restoredResultCount > 0 ? `Restored ${imageText} and ${resultText}.` : `Restored ${imageText}. Run Analyze to translate.`, "success");
  } catch (error) {
    console.warn("Could not restore uploaded photos.", error);
  } finally {
    state.isRestoringPhotos = false;
  }
}

function restoreUploadedPhotoEntry(entry) {
  const fromBlob =
    normalizeRestoredPhotoFile(entry?.workingFile, entry?.name, entry?.type) ||
    bytesToFile(entry?.workingFileBytes, entry?.name, entry?.type);
  const workingFile = fromBlob || dataUrlToFile(entry?.workingFileDataUrl, entry?.name, entry?.type);

  if (!workingFile) {
    return null;
  }

  const type = entry?.type || getFileType(workingFile);
  const originalSize = Number(entry?.originalSize) || workingFile.size;

  if (!SUPPORTED_TYPES.has(type)) {
    return null;
  }

  return {
    id: entry?.id || createId(),
    file: workingFile,
    name: entry?.name || workingFile.name || "menu-image",
    type,
    originalSize,
    workingFile,
    previewUrl: URL.createObjectURL(workingFile),
    status: "idle",
    results: [],
    error: "",
    shouldSuggestCompression: Boolean(entry?.shouldSuggestCompression ?? (originalSize >= LARGE_IMAGE_WARNING_BYTES)),
    compressionSuggestionShown: Boolean(entry?.compressionSuggestionShown),
    wasCompressed: Boolean(entry?.wasCompressed),
    processingModelLabel: "",
  };
}

async function restoreProcessedResultsIntoFiles(files) {
  try {
    const snapshot = await readProcessedResultsSnapshot();

    if (!snapshot || !Array.isArray(snapshot.entries)) {
      return;
    }

    const resultEntries = new Map(snapshot.entries.map((entry) => [entry.imageId, entry]));

    files.forEach((fileEntry) => {
      const resultEntry = resultEntries.get(fileEntry.id);

      if (!resultEntry || !doesProcessedResultMatchFile(resultEntry, fileEntry)) {
        return;
      }

      if (resultEntry.status === "done") {
        const results = normalizeProcessedResults(resultEntry.results);

        if (results.length === 0) {
          return;
        }

        fileEntry.status = "done";
        fileEntry.results = results;
        fileEntry.currency = resultEntry.currency || "";
        fileEntry.locale = resultEntry.locale || "";
        fileEntry.error = "";
        return;
      }

      if (resultEntry.status === "error") {
        fileEntry.status = "error";
        fileEntry.results = [];
        fileEntry.error = resultEntry.error || "This image could not be processed.";
      }
    });
  } catch (error) {
    console.warn("Could not restore processed results.", error);
  }
}

function normalizeProcessedResults(results) {
  if (!Array.isArray(results)) {
    return [];
  }

  return results.map(normalizeItem).filter((item) => item.translatedText || item.originalText);
}

function doesProcessedResultMatchFile(resultEntry, fileEntry) {
  return (
    resultEntry.name === fileEntry.name &&
    resultEntry.type === fileEntry.type &&
    Number(resultEntry.originalSize) === Number(fileEntry.originalSize) &&
    Number(resultEntry.workingSize) === Number(fileEntry.workingFile.size)
  );
}

function bytesToFile(bytes, name, type) {
  if (!bytes) {
    return null;
  }

  const buffer = bytes instanceof ArrayBuffer ? bytes : bytes.buffer instanceof ArrayBuffer ? bytes : null;
  
  if (!buffer) {
    return null;
  }

  return new File([buffer], name || "menu-image", { type: type || "image/jpeg" });
}

function normalizeRestoredPhotoFile(value, name, type) {
  if (!(value instanceof Blob)) {
    return null;
  }

  if (value instanceof File) {
    return value;
  }

  return new File([value], name || "menu-image", { type: type || value.type || "image/jpeg" });
}

function scheduleUploadedPhotosSave() {
  if (state.isRestoringPhotos || state.isSharedMode) {
    return;
  }

  if (state.photoSaveTimer) {
    window.clearTimeout(state.photoSaveTimer);
  }

  state.photoSaveTimer = window.setTimeout(() => {
    state.photoSaveTimer = 0;
    saveUploadedPhotos();
  }, PHOTO_STORAGE_SAVE_DELAY_MS);
}

function saveUploadedPhotos() {
  if (state.isRestoringPhotos || state.isSharedMode) {
    return Promise.resolve();
  }

  if (state.photoSaveTimer) {
    window.clearTimeout(state.photoSaveTimer);
    state.photoSaveTimer = 0;
  }

  state.photoSavePromise = state.photoSavePromise.catch(() => null).then(saveUploadedPhotosNow);
  return state.photoSavePromise;
}

function flushUploadedPhotosBeforeUnload() {
  if (state.isSharedMode) {
    return;
  }

  writeUploadedPhotoSessionSnapshotSync();
  saveUploadedPhotos();
  saveProcessedResults();
  saveCartSnapshot();
}

async function saveUploadedPhotosNow() {
  try {
    if (state.files.length === 0) {
      await deleteUploadedPhotoSnapshot();
      state.photoSaveFailed = false;
      return;
    }

    const snapshot = createUploadedPhotoSnapshot();
    const saveResults = await Promise.allSettled([
      withPhotoStorageTimeout(
        createStorableSnapshot(snapshot).then(writeUploadedPhotoSnapshotRecord),
      ),
      writeUploadedPhotoSessionSnapshot(snapshot),
    ]);

    if (saveResults.every((result) => result.status === "rejected")) {
      throw saveResults[0].reason;
    }

    state.photoSaveFailed = false;
  } catch (error) {
    if (!state.photoSaveFailed) {
      state.photoSaveFailed = true;
      console.warn("Could not preserve uploaded photos.", error);
      setStatus("This browser could not preserve uploaded photos for reload.", "error");
    }
  }
}

function clearUploadedPhotoSnapshot() {
  if (state.isSharedMode) {
    return;
  }

  if (state.photoSaveTimer) {
    window.clearTimeout(state.photoSaveTimer);
    state.photoSaveTimer = 0;
  }

  state.photoSavePromise = state.photoSavePromise
    .catch(() => null)
    .then(deleteUploadedPhotoSnapshot)
    .then(() => {
      state.photoSaveFailed = false;
    })
    .catch((error) => {
      console.warn("Could not clear uploaded photo snapshot.", error);
    });
  deleteProcessedResultsSnapshot().catch((error) => {
    console.warn("Could not clear processed results snapshot.", error);
  });
  deleteCartSnapshot().catch((error) => {
    console.warn("Could not clear cart snapshot.", error);
  });
}

function createUploadedPhotoSnapshot() {
  return {
    id: PHOTO_STORAGE_RECORD_ID,
    savedAt: Date.now(),
    activeImageId: state.activeImageId,
    files: state.files.map(serializeUploadedPhotoEntry),
  };
}

async function createStorableSnapshot(snapshot) {
  const files = await Promise.all(
    snapshot.files.map(async (entry) => ({
      ...entry,
      workingFile: undefined,
      workingFileBytes: await fileToArrayBuffer(entry.workingFile),
    })),
  );

  return { ...snapshot, files };
}

function serializeUploadedPhotoEntry(entry) { return {
    id: entry.id,
    name: entry.name,
    type: entry.type,
    originalSize: entry.originalSize,
    workingFile: entry.workingFile,
    shouldSuggestCompression: Boolean(entry.shouldSuggestCompression),
    compressionSuggestionShown: Boolean(entry.compressionSuggestionShown),
    wasCompressed: Boolean(entry.wasCompressed),
  };
}

async function serializeUploadedPhotoSessionEntry(entry) {
  return {
    ...entry,
    workingFile: undefined,
    workingFileDataUrl: await fileToDataUrl(entry.workingFile),
  };
}

async function readUploadedPhotoSnapshots() {
  const results = await Promise.allSettled([
    withPhotoStorageTimeout(readUploadedPhotoSnapshotRecord()),
    Promise.resolve().then(readUploadedPhotoSessionSnapshot),
  ]);
  const snapshots = results
    .filter((result) => result.status === "fulfilled" && result.value)
    .map((result) => result.value)
    .sort((a, b) => (Number(b.savedAt) || 0) - (Number(a.savedAt) || 0));

  if (snapshots.length > 0) {
    return snapshots;
  }

  const errors = results.filter((result) => result.status === "rejected");

  if (errors.length === results.length) {
    throw errors[0].reason;
  }

  return [];
}

function readUploadedPhotoSnapshotRecord() {
  return withPhotoStorageStore("readonly", (store) => store.get(PHOTO_STORAGE_RECORD_ID));
}

function writeUploadedPhotoSnapshotRecord(snapshot) {
  return withPhotoStorageStore("readwrite", (store) => store.put(snapshot));
}

function deleteUploadedPhotoSnapshotRecord() {
  return withPhotoStorageStore("readwrite", (store) => store.delete(PHOTO_STORAGE_RECORD_ID));
}

async function writeUploadedPhotoSessionSnapshot(snapshot) {
  const sessionSnapshot = {
    ...snapshot,
    files: await Promise.all(snapshot.files.map(serializeUploadedPhotoSessionEntry)),
  };

  sessionStorage.setItem(PHOTO_SESSION_STORAGE_KEY, JSON.stringify(sessionSnapshot));
}

function writeUploadedPhotoSessionSnapshotSync() {
  if (state.isRestoringPhotos || state.files.length === 0) {
    return false;
  }

  try {
    const snapshot = createUploadedPhotoSnapshot();
    const files = [];

    for (const entry of snapshot.files) {
      const dataUrl = photoDataUrlCache.get(entry.workingFile);

      if (!dataUrl) {
        return false;
      }

      files.push({
        ...entry,
        workingFile: undefined,
        workingFileDataUrl: dataUrl,
      });
    }

    sessionStorage.setItem(PHOTO_SESSION_STORAGE_KEY, JSON.stringify({ ...snapshot, files }));
    return true;
  } catch (error) {
    console.warn("Could not preserve uploaded photos before unload.", error);
    return false;
  }
}

function readUploadedPhotoSessionSnapshot() {
  const value = sessionStorage.getItem(PHOTO_SESSION_STORAGE_KEY);

  if (!value) {
    return null;
  }

  return JSON.parse(value);
}

function deleteUploadedPhotoSessionSnapshot() {
  sessionStorage.removeItem(PHOTO_SESSION_STORAGE_KEY);
}

async function deleteUploadedPhotoSnapshot() {
  const results = await Promise.allSettled([
    withPhotoStorageTimeout(deleteUploadedPhotoSnapshotRecord()),
    Promise.resolve().then(deleteUploadedPhotoSessionSnapshot),
  ]);

  if (results.every((result) => result.status === "rejected")) {
    throw results[0].reason;
  }
}

function createProcessedResultsSnapshot() {
  return {
    id: PROCESSED_RESULTS_RECORD_ID,
    savedAt: Date.now(),
    entries: state.files.map(serializeProcessedResultEntry).filter(Boolean),
  };
}

function serializeProcessedResultEntry(entry) {
  if (!RESTORABLE_RESULT_STATUSES.has(entry.status)) {
    return null;
  }

  if (entry.status === "done" && entry.results.length === 0) {
    return null;
  }

  return {
    imageId: entry.id,
    name: entry.name,
    type: entry.type,
    originalSize: entry.originalSize,
    workingSize: entry.workingFile.size,
    status: entry.status,
    currency: entry.currency || "",
    locale: entry.locale || "",
    results: entry.status === "done" ? entry.results : [],
    error: entry.status === "error" ? entry.error || "" : "",
  };
}

async function saveProcessedResults() {
  if (state.isRestoringPhotos || state.isSharedMode) {
    return;
  }

  const snapshot = createProcessedResultsSnapshot();

  try {
    const saveResults = await Promise.allSettled([
      withPhotoStorageTimeout(writeProcessedResultsSnapshotRecord(snapshot)),
      Promise.resolve().then(() => writeProcessedResultsSessionSnapshot(snapshot)),
    ]);

    if (saveResults.every((result) => result.status === "rejected")) {
      throw saveResults[0].reason;
    }
  } catch (error) {
    console.warn("Could not preserve processed results.", error);
  }
}

async function readProcessedResultsSnapshot() {
  const results = await Promise.allSettled([
    withPhotoStorageTimeout(readProcessedResultsSnapshotRecord()),
    Promise.resolve().then(readProcessedResultsSessionSnapshot),
  ]);
  const snapshots = results
    .filter((result) => result.status === "fulfilled" && result.value)
    .map((result) => result.value)
    .sort((a, b) => (Number(b.savedAt) || 0) - (Number(a.savedAt) || 0));

  return snapshots[0] || null;
}

function readProcessedResultsSnapshotRecord() {
  return withPhotoStorageStore("readonly", (store) => store.get(PROCESSED_RESULTS_RECORD_ID));
}

function writeProcessedResultsSnapshotRecord(snapshot) {
  return withPhotoStorageStore("readwrite", (store) => store.put(snapshot));
}

function deleteProcessedResultsSnapshotRecord() {
  return withPhotoStorageStore("readwrite", (store) => store.delete(PROCESSED_RESULTS_RECORD_ID));
}

function writeProcessedResultsSessionSnapshot(snapshot) {
  sessionStorage.setItem(PROCESSED_RESULTS_SESSION_STORAGE_KEY, JSON.stringify(snapshot));
}

function readProcessedResultsSessionSnapshot() {
  const value = sessionStorage.getItem(PROCESSED_RESULTS_SESSION_STORAGE_KEY);

  if (!value) {
    return null;
  }

  return JSON.parse(value);
}

function deleteProcessedResultsSessionSnapshot() {
  sessionStorage.removeItem(PROCESSED_RESULTS_SESSION_STORAGE_KEY);
}

async function deleteProcessedResultsSnapshot() {
  const results = await Promise.allSettled([
    withPhotoStorageTimeout(deleteProcessedResultsSnapshotRecord()),
    Promise.resolve().then(deleteProcessedResultsSessionSnapshot),
  ]);

  if (results.every((result) => result.status === "rejected")) {
    throw results[0].reason;
  }
}

async function restoreCartIntoState(files) {
  try {
    const snapshot = await readCartSnapshot();

    if (!snapshot || !Array.isArray(snapshot.items)) {
      return;
    }

    const entriesById = new Map(files.map((entry) => [entry.id, entry]));
    state.cart = snapshot.items
      .map((item) => restoreCartSnapshotItem(item, entriesById))
      .filter(Boolean);
  } catch (error) {
    console.warn("Could not restore cart.", error);
  }
}

function restoreCartSnapshotItem(item, entriesById) {
  const imageId = item?.imageId || "";
  const entry = entriesById.get(imageId);

  if (!entry || entry.status !== "done") {
    return null;
  }

  const matchingResult = entry.results.find((result) => createCartItemKey(result, imageId) === item.itemKey);

  if (!matchingResult) {
    return null;
  }

  const quantity = Math.max(1, Math.floor(Number(item.quantity) || 0));

  return {
    id: item.id || createId(),
    imageId,
    itemKey: item.itemKey,
    originalText: matchingResult.originalText || item.originalText || "",
    translatedText: matchingResult.translatedText || item.translatedText || "",
    price: matchingResult.price || item.price || "",
    priceDisplay: matchingResult.priceDisplay || item.priceDisplay || matchingResult.price || item.price || "",
    priceAmount: matchingResult.priceAmount ?? item.priceAmount ?? null,
    quantity,
  };
}

function createCartSnapshot() {
  return {
    id: CART_RECORD_ID,
    savedAt: Date.now(),
    items: state.cart.map(serializeCartSnapshotItem),
  };
}

function serializeCartSnapshotItem(item) {
  return {
    id: item.id,
    imageId: item.imageId,
    itemKey: item.itemKey,
    originalText: item.originalText,
    translatedText: item.translatedText,
    price: item.price,
    priceDisplay: item.priceDisplay,
    quantity: item.quantity,
  };
}

async function saveCartSnapshot() {
  if (state.isRestoringPhotos || state.isSharedMode) {
    return;
  }

  const snapshot = createCartSnapshot();

  try {
    const saveResults = await Promise.allSettled([
      withPhotoStorageTimeout(writeCartSnapshotRecord(snapshot)),
      Promise.resolve().then(() => writeCartSessionSnapshot(snapshot)),
    ]);

    if (saveResults.every((result) => result.status === "rejected")) {
      throw saveResults[0].reason;
    }
  } catch (error) {
    console.warn("Could not preserve cart.", error);
  }
}

async function readCartSnapshot() {
  const results = await Promise.allSettled([
    withPhotoStorageTimeout(readCartSnapshotRecord()),
    Promise.resolve().then(readCartSessionSnapshot),
  ]);
  const snapshots = results
    .filter((result) => result.status === "fulfilled" && result.value)
    .map((result) => result.value)
    .sort((a, b) => (Number(b.savedAt) || 0) - (Number(a.savedAt) || 0));

  return snapshots[0] || null;
}

function readCartSnapshotRecord() {
  return withPhotoStorageStore("readonly", (store) => store.get(CART_RECORD_ID));
}

function writeCartSnapshotRecord(snapshot) {
  return withPhotoStorageStore("readwrite", (store) => store.put(snapshot));
}

function deleteCartSnapshotRecord() {
  return withPhotoStorageStore("readwrite", (store) => store.delete(CART_RECORD_ID));
}

function writeCartSessionSnapshot(snapshot) {
  sessionStorage.setItem(CART_SESSION_STORAGE_KEY, JSON.stringify(snapshot));
}

function readCartSessionSnapshot() {
  const value = sessionStorage.getItem(CART_SESSION_STORAGE_KEY);

  if (!value) {
    return null;
  }

  return JSON.parse(value);
}

function deleteCartSessionSnapshot() {
  sessionStorage.removeItem(CART_SESSION_STORAGE_KEY);
}

async function deleteCartSnapshot() {
  const results = await Promise.allSettled([
    withPhotoStorageTimeout(deleteCartSnapshotRecord()),
    Promise.resolve().then(deleteCartSessionSnapshot),
  ]);

  if (results.every((result) => result.status === "rejected")) {
    throw results[0].reason;
  }
}

function withPhotoStorageTimeout(promise) {
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      window.setTimeout(() => reject(new Error("Photo storage timed out.")), PHOTO_STORAGE_TIMEOUT_MS);
    }),
  ]);
}

async function withPhotoStorageStore(mode, operation) {
  const db = await getPhotoStorageDb();

  return new Promise((resolve, reject) => {
    let request;
    const transaction = db.transaction(PHOTO_STORAGE_STORE_NAME, mode);
    const store = transaction.objectStore(PHOTO_STORAGE_STORE_NAME);

    transaction.oncomplete = () => resolve(request?.result);
    transaction.onerror = () => reject(transaction.error || request?.error || new Error("Photo storage failed."));
    transaction.onabort = () => reject(transaction.error || request?.error || new Error("Photo storage was aborted."));

    try {
      request = operation(store);
    } catch (error) {
      reject(error);
    }
  });
}

function getPhotoStorageDb() {
  if (photoStorageDbPromise) {
    return photoStorageDbPromise;
  }

  photoStorageDbPromise = new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("IndexedDB is not available."));
      return;
    }

    const request = indexedDB.open(PHOTO_STORAGE_DB_NAME, PHOTO_STORAGE_DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(PHOTO_STORAGE_STORE_NAME)) {
        db.createObjectStore(PHOTO_STORAGE_STORE_NAME, { keyPath: "id" });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.addEventListener("versionchange", () => db.close());
      resolve(db);
    };

    request.onerror = () => reject(request.error || new Error("Could not open photo storage."));
    request.onblocked = () => reject(new Error("Photo storage is blocked."));
  });

  photoStorageDbPromise.catch(() => {
    photoStorageDbPromise = null;
  });

  return photoStorageDbPromise;
}

async function compressUploadedImages(entries) {
  if (state.isBusy) {
    return;
  }

  const compressibleEntries = entries.filter((entry) => !entry.wasCompressed);

  if (entries.length === 0) {
    setStatus("Add at least one image before compressing.", "error");
    return;
  }

  if (compressibleEntries.length === 0) {
    setStatus("All uploaded images have already been compressed.", "error");
    updateCompressionControls();
    return;
  }

  setBusy(true);

  try {
    setStatus("Compressing images...");
    const beforeSize = compressibleEntries.reduce((total, entry) => total + entry.workingFile.size, 0);
    const compressedEntries = await compressEntries(compressibleEntries);
    const afterSize = compressedEntries.reduce((total, entry) => total + entry.workingFile.size, 0);
    replaceEntries(compressedEntries);
    removeCartEntriesForImages(
      compressedEntries
        .filter((entry) => entry.wasCompressed && entry.results.length === 0)
        .map((entry) => entry.id),
    );
    updateFlatResults();
    renderFiles();
    renderResults();
    renderCart();
    updateOversizePanel();
    saveProcessedResults();

    if (afterSize < beforeSize) {
      setStatus(`Compression saved ${formatBytes(beforeSize - afterSize)}. Run Analyze when you are ready.`, "success");
    } else {
      setStatus("No selected images became smaller. Try uploading smaller images.", "error");
    }
  } catch (error) {
    setStatus(error.message || "Image compression failed.", "error");
  } finally {
    setBusy(false);
  }
}

function revokePreviewUrls(entries) {
  entries.forEach((entry) => {
    if (entry.previewUrl) {
      URL.revokeObjectURL(entry.previewUrl);
    }
  });
}

function isEntryOversized(entry) {
  return estimateRequestBytes([entry]) > PAYLOAD_SAFETY_LIMIT_BYTES;
}

function getImageStatusIconName(status) {
  if (status === "processing") {
    return "";
  }

  if (status === "done") {
    return "check";
  }

  if (status === "error") {
    return "exclamation";
  }

  return "";
}

function getImageMeta(entry) {
  if (entry.status === "processing") {
    return "Processing";
  }

  if (entry.status === "done") {
    const count = entry.results.length;
    return `${count} item${count === 1 ? "" : "s"}`;
  }

  if (entry.status === "error") {
    return "Needs retry";
  }

  if (isEntryOversized(entry)) {
    return "Oversized";
  }

  return `${formatBytes(entry.workingFile.size)}${entry.wasCompressed ? " compressed" : ""}`;
}

function renderResults() {
  const hasResults = hasAnyResults();
  elements.copyButton.disabled = !hasResults;
  elements.resultsSection.hidden = state.files.length === 0;
  elements.resultsTabsRow.hidden = state.files.length === 0;
  elements.shareButton.hidden = !hasResults;
  elements.resultsList.classList.toggle("has-share-tab", hasResults);
  elements.shareButton.disabled = !state.isSharedMode && state.isBusy;

  if (!state.isSharedMode) {
    prepareShareUrl();
  }

  if (elements.resultsSection.hidden) {
    disconnectSwipeHintObserver();
    state.renderedResultsKey = "";
    state.renderedResultsRef = null;
    elements.resultsList.innerHTML = "";
    return;
  }

  renderChromeTabs();

  const activeEntry = getActiveEntry();
  const renderKey = getActiveResultsRenderKey(activeEntry);
  const resultsRef = activeEntry?.results || null;

  // Skip rebuilding the active card list when only background tabs or busy state changed.
  if (renderKey === state.renderedResultsKey && resultsRef === state.renderedResultsRef) {
    return;
  }

  state.renderedResultsKey = renderKey;
  state.renderedResultsRef = resultsRef;
  disconnectSwipeHintObserver();
  elements.resultsList.innerHTML = "";

  if (!activeEntry) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "Select or upload an image to see results.";
    elements.resultsList.append(empty);
    return;
  }

  if (activeEntry.status === "idle") {
    renderResultMessage("Analyze this image to see translated menu items.");
    return;
  }

  if (activeEntry.status === "processing") {
    const modelText = activeEntry.processingModelLabel ? ` with ${activeEntry.processingModelLabel}` : "";
    renderResultMessage(`Analyzing this image${modelText}...`);
    return;
  }

  if (activeEntry.status === "error") {
    renderResultMessage(activeEntry.error || "This image could not be processed. Tap Analyze on the image.");
    return;
  }

  if (activeEntry.results.length === 0) {
    renderResultMessage("No menu items were found for this image.");
    return;
  }

  const fragment = document.createDocumentFragment();
  const shouldPeekFirstCard =
    !state.isSharedMode &&
    !state.swipeHintShown &&
    !hasSeenSwipeHint() &&
    !prefersReducedMotion() &&
    state.cart.length === 0;

  activeEntry.results.forEach((item, index) => {
    const imageId = activeEntry.id;
    const cartItem = state.isSharedMode ? null : getCartItem(item, imageId);
    const card = document.createElement("article");
    card.className = `menu-result-card${state.isSharedMode ? " is-readonly" : ""}${cartItem ? " is-in-order" : ""}`;
    card.tabIndex = 0;
    card.setAttribute("role", "button");
    card.setAttribute("aria-label", `Open original text for ${item.originalText || item.translatedText || "this menu item"}`);
    card.addEventListener("click", () => {
      if (card.dataset.suppressClick === "true") {
        card.dataset.suppressClick = "false";
        return;
      }

      openResultDetail(item);
    });
    card.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openResultDetail(item);
      }
    });

    if (!state.isSharedMode) {
      attachResultSwipe(card, item, imageId);
      const removeIndicator = createSwipeIndicator("remove_shopping_cart", "result-swipe-indicator is-remove");
      const addIndicator = createSwipeIndicator("add_shopping_cart", "result-swipe-indicator is-add");
      card.append(removeIndicator, addIndicator);
    }

    const content = document.createElement("div");
    content.className = "menu-result-content";

    if (index === 0 && shouldPeekFirstCard) {
      observeSwipeHintPeek(card, content);
    }

    const textStack = document.createElement("div");
    textStack.className = "result-text-stack";
    textStack.append(
      createResultText(item.originalText, "result-original"),
      createResultText(item.translatedText, "result-translation"),
    );

    const side = document.createElement("div");
    side.className = "result-side";

    const displayPrice = getDisplayPrice(item);
    const price = document.createElement("div");
    price.className = "result-price";
    price.textContent = formatPriceDisplayForUi(displayPrice);
    price.setAttribute("aria-label", displayPrice ? `Price: ${displayPrice}` : "No price");
    side.append(price);

    const itemNoteText = getItemNoteText(item);
    const iconRow = document.createElement("div");
    iconRow.className = `result-icon-row${itemNoteText ? " has-note" : ""}`;

    if (cartItem) {
      const count = document.createElement("div");
      count.className = "result-cart-count";
      count.textContent = `×${cartItem.quantity}`;
      iconRow.append(count);
    }

    const imageSearchButton = createImageSearchButton(item);
    if (imageSearchButton) {
      iconRow.append(imageSearchButton);
    }

    if (itemNoteText) {
      const noteButton = document.createElement("button");
      noteButton.type = "button";
      noteButton.className = "note-info-button";
      const glyph = document.createElement("span");
      glyph.className = "note-info-glyph";
      glyph.textContent = "i";
      noteButton.append(glyph);
      noteButton.title = "Show note";
      noteButton.setAttribute("aria-label", `Show note for ${item.translatedText || item.originalText || "this item"}`);
      noteButton.addEventListener("click", (event) => {
        event.stopPropagation();
        openNote(item);
      });
      noteButton.addEventListener("keydown", (event) => {
        event.stopPropagation();
      });
      iconRow.append(noteButton);
    }
    if (iconRow.children.length > 0) {
      side.append(iconRow);
    }

    content.append(textStack, side);
    card.append(content);
    fragment.append(card);
  });

  elements.resultsList.append(fragment);
}

function renderChromeTabs() {
  elements.resultsTabs.innerHTML = "";
  elements.resultsTabs.hidden = state.files.length === 0;

  if (state.files.length === 0) {
    return;
  }

  const fragment = document.createDocumentFragment();

  state.files.forEach((entry, index) => {
    const tab = document.createElement("button");
    const isActive = entry.id === state.activeImageId;

    tab.type = "button";
    tab.className = `chrome-tab is-${entry.status}${isActive ? " is-active" : ""}`;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", String(isActive));
    tab.setAttribute("aria-controls", "results-list");
    tab.addEventListener("click", () => selectImage(entry.id));

    if (!state.isSharedMode) {
      const status = document.createElement("span");
      status.className = "chrome-tab-status";
      status.setAttribute("aria-hidden", "true");
      const statusIconName = getImageStatusIconName(entry.status);
      if (statusIconName) {
        const icon = document.createElement("span");
        icon.className = "material-symbols-outlined";
        icon.setAttribute("aria-hidden", "true");
        icon.textContent = statusIconName;
        status.append(icon);
      }
      tab.append(status);
    }

    const label = document.createElement("span");
    label.className = "chrome-tab-label";
    label.textContent = state.isSharedMode ? `Page ${index + 1}` : `Image ${index + 1}`;

    const count = document.createElement("span");
    count.className = "chrome-tab-count";
    count.textContent = entry.status === "done" ? String(entry.results.length) : "";

    tab.append(label, count);
    fragment.append(tab);
  });

  elements.resultsTabs.append(fragment);
  scrollActiveResultTabIntoView();
  updateResultTabsOverflowState();
}

function updateResultTabsOverflowState() {
  window.requestAnimationFrame(() => {
    const tabs = elements.resultsTabs;

    if (!tabs || tabs.hidden || !tabs.isConnected) {
      return;
    }

    const hasShare = !elements.shareButton.hidden;
    const overflows = tabs.scrollWidth > tabs.clientWidth + 1;
    const hasOverflowRight = hasShare && tabs.scrollWidth - tabs.clientWidth - tabs.scrollLeft > 1;

    elements.resultsList.classList.toggle("is-tabs-overflowing", overflows);
    tabs.classList.toggle("has-overflow-right", hasOverflowRight);
  });
}

function scrollActiveCarouselItemIntoView() {
  scrollChildIntoHorizontalView(elements.fileList, elements.fileList.querySelector(".image-slide.is-active"));
}

function scrollActiveResultTabIntoView() {
  scrollChildIntoHorizontalView(elements.resultsTabs, elements.resultsTabs.querySelector(".chrome-tab.is-active"));
}

function scrollChildIntoHorizontalView(container, child) {
  if (!container || !child || container.hidden) {
    return;
  }

  window.requestAnimationFrame(() => {
    if (!child.isConnected || !container.isConnected) {
      return;
    }

    const scrollPadding = 12;
    const currentLeft = container.scrollLeft;
    const maxLeft = Math.max(0, container.scrollWidth - container.clientWidth);
    const visibleStart = currentLeft + scrollPadding;
    const visibleEnd = currentLeft + container.clientWidth - scrollPadding;
    const childStart = child.offsetLeft;
    const childEnd = childStart + child.offsetWidth;
    let nextLeft = currentLeft;

    if (childStart < visibleStart) {
      nextLeft = childStart - scrollPadding;
    } else if (childEnd > visibleEnd) {
      nextLeft = childEnd - container.clientWidth + scrollPadding;
    } else {
      return;
    }

    nextLeft = Math.round(Math.max(0, Math.min(maxLeft, nextLeft)));

    if (Math.abs(nextLeft - currentLeft) <= 1) {
      return;
    }

    container.scrollTo({
      left: nextLeft,
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  });
}

function prefersReducedMotion() {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function hasFinePointer() {
  if (typeof window.matchMedia !== "function") {
    return true;
  }

  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

function renderResultMessage(message) {
  const empty = document.createElement("div");
  empty.className = "empty-state";
  empty.textContent = message;
  elements.resultsList.append(empty);
}

function createResultText(value, valueClassName) {
  const valueElement = document.createElement("div");
  valueElement.className = valueClassName;
  valueElement.textContent = value || "";
  return valueElement;
}

function createSwipeIndicator(iconName, className) {
  const indicator = document.createElement("div");
  indicator.className = className;

  const icon = document.createElement("span");
  icon.className = "material-symbols-outlined";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = iconName;

  indicator.append(icon);
  return indicator;
}

function attachResultSwipe(card, item, imageId) {
  card.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || event.target.closest("button")) {
      return;
    }

    card.classList.remove("is-swipe-peek");

    state.activeSwipe = {
      card,
      item,
      imageId,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      deltaX: 0,
      isHorizontal: false,
    };

    if (typeof card.setPointerCapture === "function") {
      card.setPointerCapture(event.pointerId);
    }
  });

  card.addEventListener("pointermove", (event) => {
    const swipe = state.activeSwipe;

    if (!swipe || swipe.card !== card || swipe.pointerId !== event.pointerId) {
      return;
    }

    const deltaX = event.clientX - swipe.startX;
    const deltaY = event.clientY - swipe.startY;
    const absoluteX = Math.abs(deltaX);
    const absoluteY = Math.abs(deltaY);

    if (!swipe.isHorizontal && !hasHorizontalSwipeIntent(absoluteX, absoluteY)) {
      return;
    }

    if (event.cancelable) {
      event.preventDefault();
    }

    swipe.isHorizontal = true;
    swipe.deltaX = Math.max(-RESULT_SWIPE_MAX_PX, Math.min(RESULT_SWIPE_MAX_PX, deltaX));
    card.dataset.suppressClick = "true";
    card.classList.add("is-swiping");
    card.classList.toggle("is-swipe-add", swipe.deltaX > 0);
    card.classList.toggle("is-swipe-remove", swipe.deltaX < 0);
    card.style.setProperty("--swipe-x", `${swipe.deltaX}px`);
    setResultSwipeProgress(card, swipe.deltaX);
  });

  card.addEventListener("pointerup", finishResultSwipe);
  card.addEventListener("pointercancel", cancelResultSwipe);
  card.addEventListener("touchmove", preventResultSwipeScroll, { passive: false });
}

function hasHorizontalSwipeIntent(absoluteX, absoluteY) {
  return absoluteX >= RESULT_SWIPE_INTENT_PX && absoluteX > absoluteY * RESULT_SWIPE_AXIS_LOCK_RATIO;
}

function preventResultSwipeScroll(event) {
  const swipe = state.activeSwipe;
  const [touch] = Array.from(event.touches || []);

  if (!swipe || swipe.card !== event.currentTarget || !touch) {
    return;
  }

  const absoluteX = Math.abs(touch.clientX - swipe.startX);
  const absoluteY = Math.abs(touch.clientY - swipe.startY);

  if (!swipe.isHorizontal && !hasHorizontalSwipeIntent(absoluteX, absoluteY)) {
    return;
  }

  if (event.cancelable) {
    event.preventDefault();
  }
}

function finishResultSwipe(event) {
  const swipe = state.activeSwipe;

  if (!swipe || swipe.pointerId !== event.pointerId) {
    return;
  }

  let swipeAction = null;

  if (Math.abs(swipe.deltaX) >= RESULT_SWIPE_THRESHOLD_PX) {
    if (swipe.deltaX > 0) {
      swipeAction = () => addCartItem(swipe.item, swipe.imageId);
    } else {
      swipeAction = () => removeOneCartItem(swipe.item, swipe.imageId);
    }
  }

  resetResultSwipe(swipe.card, swipeAction);
  state.activeSwipe = null;
}

function cancelResultSwipe(event) {
  const swipe = state.activeSwipe;

  if (!swipe || swipe.pointerId !== event.pointerId) {
    return;
  }

  resetResultSwipe(swipe.card);
  state.activeSwipe = null;
}

function resetResultSwipe(card, onComplete) {
  const content = card.querySelector(".menu-result-content");
  let didComplete = false;

  const complete = () => {
    if (didComplete) {
      return;
    }

    didComplete = true;
    content?.removeEventListener("transitionend", handleTransitionEnd);
    card.classList.remove("is-swipe-add", "is-swipe-remove");
    card.style.removeProperty("--swipe-x");
    card.style.removeProperty("--swipe-indicator-opacity");
    card.style.removeProperty("--swipe-icon-scale");
    onComplete?.();
  };

  const handleTransitionEnd = (event) => {
    if (event.target === content && event.propertyName === "transform") {
      complete();
    }
  };

  card.classList.remove("is-swiping");
  card.style.setProperty("--swipe-indicator-opacity", "0");
  card.style.setProperty("--swipe-icon-scale", "0.92");

  content?.addEventListener("transitionend", handleTransitionEnd);

  window.requestAnimationFrame(() => {
    card.style.setProperty("--swipe-x", "0px");
  });

  window.setTimeout(complete, 260);

  window.setTimeout(() => {
    card.dataset.suppressClick = "false";
  }, 0);
}

function setResultSwipeProgress(card, deltaX) {
  const progress = Math.min(1, Math.abs(deltaX) / RESULT_SWIPE_THRESHOLD_PX);
  const opacity = 0.24 + progress * 0.76;
  const iconScale = 0.92 + progress * 0.12;

  card.style.setProperty("--swipe-indicator-opacity", opacity.toFixed(3));
  card.style.setProperty("--swipe-icon-scale", iconScale.toFixed(3));
}

function createImageSearchButton(item) {
  const query = (item.originalText || item.translatedText || "").trim();

  if (!query) {
    return null;
  }

  const searchButton = document.createElement("button");
  searchButton.type = "button";
  searchButton.className = "image-search-button";
  searchButton.title = "Search images";
  searchButton.setAttribute("aria-label", `Search images for ${query}`);
  searchButton.addEventListener("click", (event) => {
    event.stopPropagation();
    openImageSearch(query);
  });
  searchButton.addEventListener("keydown", (event) => {
    event.stopPropagation();
  });

  const icon = document.createElement("span");
  icon.className = "material-symbols-outlined";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = "photo_library";
  searchButton.append(icon);

  return searchButton;
}

function openImageSearch(query) {
  const params = new URLSearchParams({
    tbm: "isch",
    q: query,
  });

  window.open(`https://www.google.com/search?${params.toString()}`, "_blank", "noopener,noreferrer");
}

function openNote(item) {
  renderNoteContent(item);
  elements.noteOverlay.hidden = false;
  elements.noteCloseButton.focus();
}

function closeNote() {
  elements.noteOverlay.hidden = true;
}

function getCartItem(item, imageId) {
  const itemKey = createCartItemKey(item, imageId);
  return state.cart.find((cartItem) => cartItem.itemKey === itemKey) || null;
}

function addCartItem(item, imageId) {
  const itemKey = createCartItemKey(item, imageId);
  const existingItem = state.cart.find((cartItem) => cartItem.itemKey === itemKey);

  if (existingItem) {
    existingItem.quantity += 1;
  } else {
    state.cart.push(createCartItem(item, imageId, itemKey));
  }

  markSwipeHintSeen();
  setStatus("Added to order.", "success");
  renderResults();
  renderCart();
  saveCartSnapshot();
}

function hasSeenSwipeHint() {
  return localStorage.getItem(SWIPE_HINT_STORAGE_KEY) === "1";
}

function markSwipeHintSeen() {
  state.swipeHintShown = true;
  disconnectSwipeHintObserver();
  localStorage.setItem(SWIPE_HINT_STORAGE_KEY, "1");
}

function getActiveResultsRenderKey(activeEntry) {
  if (!activeEntry) {
    return "none";
  }

  const cartKey = state.isSharedMode
    ? ""
    : state.cart
      .filter((item) => item.imageId === activeEntry.id)
      .map((item) => `${item.itemKey}:${item.quantity}`)
      .join("|");

  return [
    state.isSharedMode ? "shared" : "local",
    activeEntry.id,
    activeEntry.status,
    activeEntry.processingModelLabel || "",
    activeEntry.error || "",
    activeEntry.results.length,
    cartKey,
  ].join("\u001e");
}

function triggerSwipeHintPeek(card, content) {
  if (state.swipeHintShown || hasSeenSwipeHint() || state.cart.length > 0 || !card.isConnected) {
    return;
  }

  state.swipeHintShown = true;
  card.classList.add("is-swipe-peek");
  content.addEventListener(
    "animationend",
    () => {
      card.classList.remove("is-swipe-peek");
    },
    { once: true },
  );
}

function observeSwipeHintPeek(card, content) {
  disconnectSwipeHintObserver();

  if (typeof IntersectionObserver !== "function") {
    triggerSwipeHintPeek(card, content);
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) {
        return;
      }

      disconnectSwipeHintObserver();
      triggerSwipeHintPeek(card, content);
    },
    {
      rootMargin: "0px 0px -72px 0px",
      threshold: 0.5,
    },
  );

  state.swipeHintObserver = observer;
  observer.observe(card);
}

function disconnectSwipeHintObserver() {
  if (state.swipeHintObserver) {
    state.swipeHintObserver.disconnect();
    state.swipeHintObserver = null;
  }
}

function removeOneCartItem(item, imageId) {
  const cartItem = getCartItem(item, imageId);

  if (!cartItem) {
    setStatus("Item is not in order.");
    return;
  }

  cartItem.quantity -= 1;

  if (cartItem.quantity <= 0) {
    state.cart = state.cart.filter((itemInCart) => itemInCart.id !== cartItem.id);
  }

  setStatus("Removed from order.");
  renderResults();
  renderCart();
  saveCartSnapshot();
}

function createCartItem(item, imageId, itemKey = createCartItemKey(item, imageId)) {
  return {
    id: createId(),
    imageId,
    itemKey,
    originalText: item.originalText || "",
    translatedText: item.translatedText || "",
    price: item.price || "",
    priceDisplay: getDisplayPrice(item),
    priceAmount: item.priceAmount ?? null,
    quantity: 1,
  };
}

function createCartItemKey(item, imageId) {
  return [
    imageId,
    normalizeCartKeyPart(item.originalText),
    normalizeCartKeyPart(item.translatedText),
    normalizeCartKeyPart(item.price),
  ].join("\u001f");
}

function normalizeCartKeyPart(value) {
  return String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
}

function removeCartEntriesForImages(imageIds) {
  const ids = new Set(imageIds);
  const nextCart = state.cart.filter((item) => !ids.has(item.imageId));

  if (nextCart.length === state.cart.length) {
    return;
  }

  state.cart = nextCart;
  renderCart();
  saveCartSnapshot();
}

function updateCartQuantity(cartItemId, delta) {
  const item = state.cart.find((cartItem) => cartItem.id === cartItemId);

  if (!item) {
    return;
  }

  item.quantity += delta;

  if (item.quantity <= 0) {
    state.cart = state.cart.filter((cartItem) => cartItem.id !== cartItemId);
  }

  renderResults();
  renderCart();
  saveCartSnapshot();
}

function getCartItemCount() {
  return state.cart.reduce((total, item) => total + item.quantity, 0);
}

function hasActiveResultItems() {
  return (getActiveEntry()?.results.length || 0) > 0;
}

function getDisplayPrice(item) {
  return stringifyField(item?.priceDisplay) || stringifyField(item?.price);
}

function formatPriceDisplayForUi(value) {
  return stringifyField(value)
    .replace(/(\p{Sc})[ \t]+(?=\d)/gu, "$1\u00a0")
    .replace(/(\d)[ \t]+(?=\p{Sc})/gu, "$1\u00a0");
}

function getOriginalPriceNote(item) {
  const price = stringifyField(item?.price);
  const priceDisplay = stringifyField(item?.priceDisplay);

  if (!price || !priceDisplay || normalizeCopyText(price) === normalizeCopyText(priceDisplay)) {
    return "";
  }

  return price;
}

function getItemNoteText(item) {
  return [stringifyField(item?.note), getOriginalPriceNote(item)].filter(Boolean).join("\n\n");
}

function renderNoteContent(item) {
  const note = stringifyField(item?.note);
  const originalPrice = getOriginalPriceNote(item);
  const fragment = document.createDocumentFragment();

  if (note) {
    const noteText = document.createElement("p");
    noteText.textContent = note;
    fragment.append(noteText);
  }

  if (originalPrice) {
    const priceRow = document.createElement("div");
    priceRow.className = "note-price-reference";

    const icon = document.createElement("span");
    icon.className = "material-symbols-outlined";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = "universal_currency_alt";

    const value = document.createElement("span");
    value.className = "note-price-value";
    value.textContent = originalPrice;

    priceRow.append(icon, value);
    fragment.append(priceRow);
  }

  elements.noteText.replaceChildren(fragment);
}

function getCartLineAmountText(item) {
  const priceText = getDisplayPrice(item);
  const price = parseCartPrice(priceText);

  if (!price) {
    return priceText;
  }

  return formatCartAmount({
    ...price,
    amount: price.amount * item.quantity,
  });
}

function calculateCartTotal() {
  const candidates = [];
  let isPartial = false;

  for (const item of state.cart) {
    const priceText = getDisplayPrice(item);

    if (!priceText) {
      isPartial = true;
      continue;
    }

    const price = parseCartPrice(priceText);

    if (!price || !isCartTotalCandidate(price)) {
      isPartial = true;
      continue;
    }

    candidates.push({
      price,
      quantity: item.quantity,
      signKey: getCartPriceSignKey(price),
      styleKey: getCartPriceStyleKey(price),
    });
  }

  if (candidates.length === 0) {
    return null;
  }

  const dominantSignKey = getDominantCartKey(candidates, "signKey");
  const dominantStyleKey = getDominantCartKey(
    candidates.filter((candidate) => candidate.signKey === dominantSignKey),
    "styleKey",
  );
  const stylePrice = candidates.find((candidate) => candidate.styleKey === dominantStyleKey)?.price || candidates[0].price;
  const total = {
    amount: 0,
    prefix: stylePrice.prefix,
    suffix: stylePrice.suffix,
    decimals: stylePrice.decimals,
    decimalSeparator: stylePrice.decimalSeparator,
    thousandsSeparator: stylePrice.thousandsSeparator,
    isPartial,
  };

  candidates.forEach((candidate) => {
    if (candidate.signKey !== dominantSignKey) {
      total.isPartial = true;
      return;
    }

    total.amount += candidate.price.amount * candidate.quantity;
    total.decimals = Math.max(total.decimals, candidate.price.decimals);
  });

  total.decimalSeparator = total.decimalSeparator || stylePrice.decimalSeparator;
  total.thousandsSeparator = total.thousandsSeparator || stylePrice.thousandsSeparator;

  return total;
}

function isCartTotalCandidate(price) {
  const signText = `${price.prefix} ${price.suffix}`;
  const ambiguousWords = /\b(from|starting|starts|start|add|extra|addon|add-on|supplement|upcharge|approx|about|around|market|varies)\b/i;

  return !/[+]/.test(signText) && !ambiguousWords.test(signText);
}

function getCartPriceSignKey(price) {
  return `${price.prefix}${price.suffix}`.replace(/\s+/g, "").toLowerCase();
}

function getCartPriceStyleKey(price) {
  return [
    price.prefix,
    price.suffix,
    price.decimalSeparator,
    price.thousandsSeparator,
  ].join("\u001f");
}

function getDominantCartKey(candidates, keyName) {
  const counts = new Map();

  candidates.forEach((candidate) => {
    counts.set(candidate[keyName], (counts.get(candidate[keyName]) || 0) + candidate.quantity);
  });

  let dominantKey = "";
  let dominantCount = -1;

  counts.forEach((count, key) => {
    if (count > dominantCount || (count === dominantCount && dominantKey === "" && key !== "")) {
      dominantKey = key;
      dominantCount = count;
    }
  });

  return dominantKey;
}

function parseCartPrice(value) {
  const text = String(value || "").trim();
  const matches = Array.from(text.matchAll(/\d[\d,.]*/g));

  if (matches.length !== 1) {
    return null;
  }

  const match = matches[0];
  const rawAmount = match[0];
  const normalizedAmount = normalizeCartAmount(rawAmount);
  const amount = Number(normalizedAmount.value);

  if (!Number.isFinite(amount)) {
    return null;
  }

  return {
    amount,
    prefix: text.slice(0, match.index).trim(),
    suffix: text.slice(match.index + rawAmount.length).trim(),
    decimals: normalizedAmount.decimals,
    decimalSeparator: normalizedAmount.decimalSeparator,
    thousandsSeparator: normalizedAmount.thousandsSeparator,
  };
}

function normalizeCartAmount(value) {
  const text = String(value || "");
  const lastComma = text.lastIndexOf(",");
  const lastDot = text.lastIndexOf(".");
  let decimalSeparator = "";

  if (lastComma >= 0 && lastDot >= 0) {
    decimalSeparator = lastComma > lastDot ? "," : ".";
  } else if (lastComma >= 0) {
    decimalSeparator = inferDecimalSeparator(text, ",");
  } else if (lastDot >= 0) {
    decimalSeparator = inferDecimalSeparator(text, ".");
  }

  if (!decimalSeparator) {
    return {
      value: text.replace(/[,.]/g, ""),
      decimals: 0,
      decimalSeparator: "",
      thousandsSeparator: getThousandsSeparator(text, ""),
    };
  }

  const decimalIndex = text.lastIndexOf(decimalSeparator);
  const integerPart = text.slice(0, decimalIndex).replace(/[,.]/g, "");
  const decimalPart = text.slice(decimalIndex + 1).replace(/[,.]/g, "");

  return {
    value: `${integerPart || "0"}.${decimalPart}`,
    decimals: decimalPart.length,
    decimalSeparator,
    thousandsSeparator: getThousandsSeparator(text, decimalSeparator),
  };
}

function getThousandsSeparator(value, decimalSeparator) {
  const thousandsSeparator = decimalSeparator === "," ? "." : ",";

  if (value.includes(thousandsSeparator)) {
    return thousandsSeparator;
  }

  if (!decimalSeparator && value.includes(",")) {
    return ",";
  }

  if (!decimalSeparator && value.includes(".")) {
    return ".";
  }

  return "";
}

function inferDecimalSeparator(value, separator) {
  const parts = value.split(separator);
  const lastPart = parts[parts.length - 1] || "";

  if (parts.length === 2) {
    return lastPart.length > 0 && lastPart.length <= 2 ? separator : "";
  }

  const hasThousandsGroups = parts.slice(1).every((part) => part.length === 3);

  if (hasThousandsGroups) {
    return "";
  }

  return lastPart.length > 0 && lastPart.length <= 2 ? separator : "";
}

function formatCartAmount({ amount, prefix, suffix, decimals, decimalSeparator = ".", thousandsSeparator = ",", isPartial = false }) {
  const fixedAmount = formatCartNumber(amount, decimals, decimalSeparator, thousandsSeparator);
  const prefixGap = prefix && /[A-Za-z]$/.test(prefix) ? " " : "";
  const suffixGap = suffix && /^[A-Za-z]/.test(suffix) ? " " : "";
  const partialMarker = isPartial ? "+" : "";

  return `${prefix || ""}${prefixGap}${fixedAmount}${suffixGap}${suffix || ""}${partialMarker}`;
}

function formatCartNumber(amount, decimals, decimalSeparator, thousandsSeparator) {
  const [integerPart, decimalPart] = amount.toFixed(decimals).split(".");
  const groupedInteger = thousandsSeparator
    ? integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, thousandsSeparator)
    : integerPart;

  if (!decimalPart) {
    return groupedInteger;
  }

  return `${groupedInteger}${decimalSeparator || "."}${decimalPart}`;
}

function renderCart() {
  const itemCount = state.isSharedMode ? 0 : getCartItemCount();
  const itemCountText = `${itemCount} item${itemCount === 1 ? "" : "s"}`;
  const shouldShowOrderBar = !state.isSharedMode && (hasActiveResultItems() || itemCount > 0);
  const total = state.isSharedMode ? null : calculateCartTotal();
  const totalText = total ? formatCartAmount(total) : "";
  const orderBarText = itemCount > 0 && totalText ? `${itemCountText} • ${totalText}` : itemCount > 0 ? itemCountText : "Swipe";

  elements.orderBar.hidden = !shouldShowOrderBar;
  document.body.classList.toggle("has-order-bar", shouldShowOrderBar);
  elements.orderBarButton.setAttribute("aria-label", itemCount > 0 ? `Order, ${itemCountText}` : "Swipe right to add to order");
  elements.orderBarIcon.hidden = itemCount === 0;
  elements.orderBarSwipeIcon.hidden = itemCount > 0;
  elements.orderBarHintSuffix.hidden = itemCount > 0;
  elements.orderBarHintCartIcon.hidden = itemCount > 0;
  elements.orderBarCount.textContent = orderBarText;
  elements.orderModalCount.textContent = itemCountText;
  elements.orderCopyButton.hidden = itemCount === 0;
  elements.orderCopyButton.disabled = itemCount === 0;
  elements.splitBillButton.hidden = itemCount === 0;
  elements.orderTotalRow.hidden = !total;
  elements.orderTotalAmount.textContent = total ? formatCartAmount(total) : "";
  elements.orderList.classList.toggle("has-total", Boolean(total));

  if (!shouldShowOrderBar && !elements.orderModal.hidden) {
    closeOrderModal();
  }

  renderOrderList();
}

function createOrderEmptyIcon(iconName) {
  const icon = document.createElement("span");
  icon.className = `material-symbols-outlined order-empty-icon is-${iconName.replace(/_/g, "-")}`;
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = iconName;
  return icon;
}

function renderOrderList() {
  elements.orderList.innerHTML = "";

  if (state.cart.length === 0) {
    const empty = document.createElement("div");
    empty.className = "order-empty-state";

    const emptyLine = document.createElement("span");
    emptyLine.className = "order-empty-line";
    emptyLine.append("Pick favorites, then show this to staff", createOrderEmptyIcon("person_apron"));

    empty.append(emptyLine);
    elements.orderList.append(empty);
    return;
  }

  const fragment = document.createDocumentFragment();

  state.cart.forEach((item) => {
    const row = document.createElement("article");
    row.className = "order-item";

    const textStack = document.createElement("div");
    textStack.className = "order-item-text";

    const original = document.createElement("p");
    original.className = "order-item-original";
    original.textContent = item.originalText || item.translatedText || "Menu item";

    const translation = document.createElement("p");
    translation.className = "order-item-translation";
    translation.textContent = item.translatedText || item.originalText || "";

    textStack.append(original, translation);

    const quantity = document.createElement("div");
    quantity.className = "order-item-quantity";
    quantity.textContent = `×${item.quantity}`;

    const side = document.createElement("div");
    side.className = "order-item-side";

    const price = document.createElement("div");
    price.className = "order-item-price";
    price.textContent = formatPriceDisplayForUi(getCartLineAmountText(item));

    const controls = document.createElement("div");
    controls.className = "order-quantity-controls";
    controls.append(
      createQuantityButton("remove", `Remove one ${item.translatedText || item.originalText || "item"}`, () => updateCartQuantity(item.id, -1)),
      createQuantityButton("add", `Add one ${item.translatedText || item.originalText || "item"}`, () => updateCartQuantity(item.id, 1)),
    );

    side.append(price, controls);
    row.append(textStack, quantity, side);
    fragment.append(row);
  });

  elements.orderList.append(fragment);
}

function createQuantityButton(iconName, label, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "order-quantity-button";
  button.setAttribute("aria-label", label);
  let lastTouchActionAt = 0;

  button.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "touch") {
      return;
    }

    // On mobile, we re-render the order list on each change. Handling on pointerdown
    // avoids missed taps when the DOM updates before the synthetic click fires.
    lastTouchActionAt = Date.now();
    event.preventDefault();
    onClick();
  });

  button.addEventListener("click", (event) => {
    if (Date.now() - lastTouchActionAt < 700) {
      event.preventDefault();
      return;
    }
    onClick();
  });

  const icon = document.createElement("span");
  icon.className = "material-symbols-outlined";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = iconName;

  button.append(icon);
  return button;
}

function openOrderModal() {
  if (state.isSharedMode) {
    return;
  }

  renderCart();
  elements.orderModal.hidden = false;
  elements.orderModalClose.focus();
}

function closeOrderModal() {
  elements.orderModal.hidden = true;
}

function buildHandoffPayload() {
  const items = state.cart.map((cartItem) => {
    return {
      originalName: cartItem.originalText || "",
      translatedName: cartItem.translatedText || "",
      quantity: cartItem.quantity,
      unitAmount: cartItem.priceAmount ?? null,
      priceText: getDisplayPrice(cartItem),
    };
  });

  const source = getHandoffSource();

  return {
    type: HANDOFF_ORDER,
    version: 1,
    sentAt: Date.now(),
    currency: source.currency,
    locale: source.locale,
    apiKey: elements.apiKey.value.trim(),
    items,
  };
}

function getHandoffSource() {
  for (const cartItem of state.cart) {
    const entry = state.files.find((file) => file.id === cartItem.imageId);
    if (entry?.currency && entry?.locale) {
      return { currency: entry.currency || "", locale: entry.locale || "" };
    }
  }

  return { currency: "", locale: "" };
}

function sendOrderToShareceipt() {
  if (state.cart.length === 0) {
    return;
  }

  const targetOrigin = new URL(SHARECEIPT_URL, window.location.href).origin;
  const tab = window.open(SHARECEIPT_URL, "_blank");

  if (!tab) {
    setStatus("Allow pop-ups to send this order to Shareceipt.", "error");
    return;
  }

  const payload = buildHandoffPayload();
  let settled = false;

  const onMessage = (event) => {
    if (event.source !== tab) {
      return;
    }

    if (event.data?.type === HANDOFF_READY) {
      tab.postMessage(payload, targetOrigin);
      return;
    }

    if (event.data?.type === HANDOFF_ACK) {
      settled = true;
      window.clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      setStatus("Order sent to Shareceipt.", "success");
    }
  };

  const timer = window.setTimeout(() => {
    if (settled) {
      return;
    }

    window.removeEventListener("message", onMessage);
    setStatus("Shareceipt did not respond. Try again.", "error");
  }, HANDOFF_TIMEOUT_MS);

  window.addEventListener("message", onMessage);
}

async function maybeSuggestCompression(entries) {
  const largeEntries = entries.filter((entry) => {
    return entry.shouldSuggestCompression && !entry.compressionSuggestionShown && !entry.wasCompressed;
  });

  if (largeEntries.length === 0) {
    return [];
  }

  largeEntries.forEach((entry) => {
    entry.compressionSuggestionShown = true;
  });
  scheduleUploadedPhotosSave();

  const totalBytes = largeEntries.reduce((sum, entry) => sum + entry.workingFile.size, 0);
  const body = document.createElement("div");

  const message = document.createElement("p");
  message.className = "modal-title-text";
  message.textContent = largeEntries.length === 1
    ? "Compress large image first?"
    : `Compress ${largeEntries.length} large images first?`;

  const detail = document.createElement("p");
  detail.className = "modal-muted-text";
  detail.textContent = `${formatBytes(totalBytes)} total. This can make upload and analysis faster.`;

  body.append(message, detail);

  const shouldCompress = await showAppModal({
    body,
    confirmText: "Compress",
    cancelText: "Original",
    showCancel: true,
  });

  return shouldCompress ? largeEntries : [];
}

function openResultDetail(item) {
  const body = document.createElement("div");
  body.className = "modal-result-layout";

  const textStack = document.createElement("div");
  textStack.className = "modal-result-text";

  const original = document.createElement("p");
  original.className = "modal-original-text";
  original.textContent = item.originalText || "";

  const translation = document.createElement("p");
  translation.className = "modal-translation-text";
  translation.textContent = item.translatedText || "";

  textStack.append(original, translation);
  body.append(textStack);

  const displayPrice = getDisplayPrice(item);

  if (displayPrice) {
    const price = document.createElement("div");
    price.className = "modal-price-text";
    price.textContent = formatPriceDisplayForUi(displayPrice);
    body.append(price);
  }

  showAppModal({
    body,
    confirmText: "",
    showCancel: false,
    hideActions: true,
  });
}

function hasApiKey() {
  return Boolean(elements.apiKey.value.trim());
}

function getInitialApiKey() {
  const hashKey = getApiKeyFromHash();

  removeApiKeyFromHash();

  if (hashKey) {
    localStorage.setItem(API_KEY_STORAGE_KEY, hashKey);
    return hashKey;
  }

  return localStorage.getItem(API_KEY_STORAGE_KEY) || "";
}

function getApiKeyFromHash() {
  return getHashParams().get(API_KEY_HASH_PARAM)?.trim() || "";
}

function getHashParams() {
  const hash = window.location.hash.startsWith("#") ? window.location.hash.slice(1) : window.location.hash;
  return new URLSearchParams(hash);
}

function removeApiKeyFromHash() {
  const params = getHashParams();

  if (!params.has(API_KEY_HASH_PARAM)) {
    return;
  }

  params.delete(API_KEY_HASH_PARAM);
  const nextHash = params.toString();
  const nextUrl = `${window.location.pathname}${window.location.search}${nextHash ? `#${nextHash}` : ""}`;
  window.history.replaceState(null, "", nextUrl);
}

function syncApiKeyFromHash() {
  const hasHashKey = getHashParams().has(API_KEY_HASH_PARAM);
  const key = getApiKeyFromHash();

  if (!hasHashKey) {
    return;
  }

  removeApiKeyFromHash();

  if (!key) {
    return;
  }

  elements.apiKey.value = key;
  localStorage.setItem(API_KEY_STORAGE_KEY, key);
  updateApiKeyState();
}

function showAppAlert(titleText, messageText) {
  const body = document.createElement("div");

  const title = document.createElement("p");
  title.className = "modal-title-text";
  title.textContent = titleText;

  const message = document.createElement("p");
  message.className = "modal-muted-text";
  message.textContent = messageText;

  body.append(title, message);

  return showAppModal({
    body,
    showCancel: false,
    hideActions: true,
  });
}

function getNothingToTranslateMessage() {
  return "Use Retry to translate again";
}

function showNothingToTranslateAlert() {
  return showAppAlert(getNothingToTranslateMessage(), "Everything is already translated.");
}

function showAppModal({ body, confirmText = "OK", cancelText = "Cancel", showCancel = true, hideActions = false }) {
  if (state.modalResolver) {
    closeAppModal(false);
  }

  elements.appModalBody.innerHTML = "";

  if (typeof body === "string") {
    const message = document.createElement("p");
    message.textContent = body;
    elements.appModalBody.append(message);
  } else if (body) {
    elements.appModalBody.append(body);
  }

  elements.appModalConfirm.textContent = confirmText;
  elements.appModalCancel.textContent = cancelText;
  elements.appModalCancel.hidden = !showCancel;
  elements.appModalConfirm.hidden = hideActions;
  elements.appModalActions.hidden = hideActions;
  elements.appModalActions.classList.toggle("single-action", !showCancel);
  elements.appModal.hidden = false;
  (hideActions ? elements.appModalClose : elements.appModalConfirm).focus();

  return new Promise((resolve) => {
    state.modalResolver = resolve;
  });
}

function closeAppModal(result) {
  if (elements.appModal.hidden) {
    return;
  }

  elements.appModal.hidden = true;

  if (state.modalResolver) {
    const resolver = state.modalResolver;
    state.modalResolver = null;
    resolver(Boolean(result));
  }
}

function promptForApiKey() {
  setStatus("Paste a Gemini API key to continue.", "error");
  openKeyModal();
}

function openKeyModal() {
  if (state.isSharedMode) {
    return;
  }

  elements.keyModalInput.value = elements.apiKey.value;
  updateKeyModalModelChoice();
  elements.keyModal.hidden = false;
  elements.keyModalClose.focus();
}

function closeKeyModal() {
  elements.keyModal.hidden = true;
}

function syncApiKeyFromModalInput() {
  const key = elements.keyModalInput.value.trim();
  elements.apiKey.value = key;

  if (key) {
    localStorage.setItem(API_KEY_STORAGE_KEY, key);
  } else {
    localStorage.removeItem(API_KEY_STORAGE_KEY);
  }

  removeApiKeyFromHash();
  updateApiKeyState();
}

function selectKeyModalInputOnPointer() {
  window.setTimeout(() => elements.keyModalInput.select(), 0);
}

function clearApiKeyFromModal() {
  elements.keyModalInput.value = "";
  elements.apiKey.value = "";
  localStorage.removeItem(API_KEY_STORAGE_KEY);
  removeApiKeyFromHash();
  updateApiKeyState();
  elements.keyModalInput.focus();
}

function updateApiKeyState() {
  const hasKey = hasApiKey();
  elements.apiKeyState.textContent = getSelectedModelConfig().label;
  elements.apiKeyCheck.hidden = !hasKey;
  elements.apiKeyButton.classList.toggle("is-set", hasKey);
}

function getSelectedModelChoice() {
  const storedChoice = localStorage.getItem(MODEL_STORAGE_KEY);
  return Object.hasOwn(GEMINI_MODELS, storedChoice) ? storedChoice : DEFAULT_MODEL_CHOICE;
}

function getSelectedModelConfig() {
  return GEMINI_MODELS[getSelectedModelChoice()] || GEMINI_MODELS[DEFAULT_MODEL_CHOICE];
}

function getModelLabelByApiModel(apiModel) {
  const config = Object.values(GEMINI_MODELS).find((modelConfig) => modelConfig.apiModel === apiModel);
  return config?.label || apiModel;
}

function setSelectedModelChoice(choice) {
  const nextChoice = Object.hasOwn(GEMINI_MODELS, choice) ? choice : DEFAULT_MODEL_CHOICE;
  localStorage.setItem(MODEL_STORAGE_KEY, nextChoice);
}

function getKeyModalModelChoice() {
  return elements.modelInputs.find((input) => input.checked)?.value || getSelectedModelChoice();
}

function toggleKeyModalModelChoice(event) {
  const control = event.target.closest(".model-choice-control");

  if (!control || !elements.modelChoiceField.contains(control)) {
    return;
  }

  event.preventDefault();

  const currentChoice = getKeyModalModelChoice();
  const nextChoice = currentChoice === "flash" ? "lite" : "flash";
  setKeyModalModelChoice(nextChoice);
  setSelectedModelChoice(nextChoice);
  updateApiKeyState();
}

function setKeyModalModelChoice(choice) {
  const nextChoice = Object.hasOwn(GEMINI_MODELS, choice) ? choice : DEFAULT_MODEL_CHOICE;

  elements.modelInputs.forEach((input) => {
    input.checked = input.value === nextChoice;
  });

  elements.modelChoiceHint.textContent = GEMINI_MODELS[nextChoice].hint;
}

function updateKeyModalModelChoice() {
  setKeyModalModelChoice(getSelectedModelChoice());
}

async function analyzeImages({ entries, entriesToCompress = [] }) {
  if (state.isBusy || state.isSharedMode) {
    return;
  }

  const validationError = validateReady(entries);
  if (validationError) {
    if (!hasApiKey()) {
      promptForApiKey();
      return;
    }

    setStatus(validationError, "error");
    return;
  }

  setBusy(true);

  try {
    let entriesToSend = entries;
    const targetsToCompress = entriesToCompress.filter((entry) => !entry.wasCompressed);

    if (targetsToCompress.length > 0) {
      setStatus("Compressing images...");
      const compressedEntries = await compressEntries(targetsToCompress);
      const compressedById = new Map(compressedEntries.map((entry) => [entry.id, entry]));
      replaceEntries(compressedEntries);
      entriesToSend = entries.map((entry) => compressedById.get(entry.id) || entry);
      renderFiles();
    }

    const oversizedEntries = entriesToSend.filter(isEntryOversized);
    if (oversizedEntries.length > 0) {
      updateOversizePanel();
      setStatus("One or more images are too large. Compress them, analyze safe images, or remove them.", "error");
      return;
    }

    const payloadEstimate = estimateRequestBytes(entriesToSend);
    state.lastPayloadEstimate = payloadEstimate;
    updatePayloadMeter();

    entriesToSend.forEach((entry) => {
      entry.results = [];
      entry.error = "";
      entry.status = "idle";
      entry.processingModelLabel = "";
    });
    removeCartEntriesForImages(entriesToSend.map((entry) => entry.id));
    state.activeImageId = entriesToSend[0].id;
    updateFlatResults();
    renderResults();
    renderCart();
    elements.oversizePanel.hidden = true;
    await saveProcessedResults();

    let successCount = 0;
    let failedCount = 0;
    let activeModel = getSelectedModelConfig().apiModel;
    const totalImages = entriesToSend.length;

    for (let index = 0; index < entriesToSend.length; index += 1) {
      const entry = entriesToSend[index];
      const modelLabel = getModelLabelByApiModel(activeModel);
      entry.status = "processing";
      entry.error = "";
      entry.processingModelLabel = modelLabel;
      renderFiles();
      renderResults();
      renderCart();

      const label = totalImages === 1 ? `Analyzing ${entry.name} with ${modelLabel}...` : `Analyzing image ${index + 1} of ${totalImages} with ${modelLabel}...`;
      setStatus(label);
      updateProgress(index / totalImages);

      try {
        entry.results = await callGemini([entry], activeModel);
        entry.status = "done";
        successCount += 1;
        await saveProcessedResults();
      } catch (error) {
        entry.results = [];
        entry.error = error.message || "This image could not be processed.";
        entry.status = "error";
        updateFlatResults();
        renderFiles();
        renderResults();
        renderCart();
        await saveProcessedResults();

        const fallbackResult = await applyLiteForRun(entry, error);

        if (fallbackResult.applied) {
          activeModel = FALLBACK_MODEL;
        }

        if (fallbackResult.success) {
          successCount += 1;
        } else {
          failedCount += 1;
        }
      }

      updateFlatResults();
      renderFiles();
      renderResults();
      renderCart();
      updateProgress((index + 1) / totalImages);
      await saveProcessedResults();
    }

    const itemCount = state.results.length;
    const summary = `Done. Processed ${successCount} image${successCount === 1 ? "" : "s"} and extracted ${itemCount} item${itemCount === 1 ? "" : "s"}.`;
    setStatus(failedCount > 0 ? `${summary} ${failedCount} image${failedCount === 1 ? "" : "s"} failed.` : summary, failedCount > 0 ? "error" : "success");
  } catch (error) {
    setStatus(error.message || "Something went wrong while analyzing the menu.", "error");
  } finally {
    updateOversizePanel();
    setBusy(false);
  }
}

function validateReady(entries = state.files) {
  if (!elements.apiKey.value.trim()) {
    return "Paste a Gemini API key to continue.";
  }

  if (entries.length === 0) {
    return "Add at least one menu image before analyzing.";
  }

  return "";
}

class GeminiRequestError extends Error {
  constructor(message, status, model) {
    super(message);
    this.name = "GeminiRequestError";
    this.status = status;
    this.model = model;
  }
}

async function applyLiteForRun(entry, error) {
  if (!canRetryWithFallback(error)) {
    return { applied: false, success: false };
  }

  const shouldRetry = await confirmLiteForRun();

  if (!shouldRetry) {
    return { applied: false, success: false };
  }

  setSelectedModelChoice("lite");
  setKeyModalModelChoice("lite");
  updateApiKeyState();

  entry.status = "processing";
  entry.error = "";
  entry.processingModelLabel = getModelLabelByApiModel(FALLBACK_MODEL);
  setStatus(`Retrying ${entry.name} with ${entry.processingModelLabel}...`);
  renderFiles();
  renderResults();
  renderCart();

  try {
    entry.results = await callGemini([entry], FALLBACK_MODEL);
    entry.status = "done";
    await saveProcessedResults();
    return { applied: true, success: true };
  } catch (fallbackError) {
    entry.results = [];
    entry.error = fallbackError.message || "Lite retry failed.";
    entry.status = "error";
    await saveProcessedResults();
    return { applied: true, success: false };
  }
}

function canRetryWithFallback(error) {
  if (!(error instanceof GeminiRequestError) || error.model === FALLBACK_MODEL) {
    return false;
  }

  return ![400, 401, 403].includes(error.status);
}

function confirmLiteForRun() {
  const body = document.createElement("div");

  const message = document.createElement("p");
  message.className = "modal-title-text";
  message.textContent = "Flash may be busy. Try Lite?";

  body.append(message);

  return showAppModal({
    body,
    confirmText: "Use Lite",
    cancelText: "Retry later",
    showCancel: true,
  });
}

async function callGemini(entries, model = DEFAULT_MODEL) {
  const apiKey = elements.apiKey.value.trim();
  const targetConfig = getTargetLanguageConfig();
  const parts = [];

  for (const entry of entries) {
    const data = await fileToBase64(entry.workingFile);
    parts.push({
      inline_data: {
        mime_type: entry.type,
        data,
      },
    });
  }

  parts.push({
    text: buildPrompt(targetConfig.promptValue),
  });

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts,
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json",
          responseJsonSchema: MENU_SCHEMA,
        },
      }),
    },
  );

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    const message = payload?.error?.message || `Gemini request failed with HTTP ${response.status}.`;
    throw new GeminiRequestError(message, response.status, model);
  }

  return applyGeminiResult(entries[0], parseGeminiItems(payload));
}

function applyGeminiResult(entry, result) {
  entry.currency = result.currency;
  entry.locale = result.locale;
  return result.items;
}

function buildPrompt(targetLanguage) {
  return [
    "You are extracting visible menu rows from one or more menu images.",
    `Target language: ${targetLanguage}.`,
    "Return only JSON that matches the response schema.",
    "Extract one JSON item for each visible menu item row.",
    "originalText: copy the visible item name and any visible description that belongs to that item, excluding prices.",
    `translatedText: faithfully translate originalText into ${targetLanguage}. Do not summarize, omit, or add explanations.`,
    "price: copy only the visible price text for that row exactly as written. Preserve visible line breaks between separate price lines. If no price is visible, use an empty string.",
    "priceDisplay: price rewritten to be readable in the target language. Always fill this in whenever price is non-empty.",
    "Translate any words or abbreviations inside price - serving sizes, containers, units, variant labels - into ${targetLanguage}. For example a German \"1/8 € 5,50 Flasche € 28,00\" keeps both amounts and translates the glass and bottle labels.",
    "Rewrite numerals that are not Western Arabic digits into Western Arabic digits, so a Japanese \"二・五〇〇円\" becomes \"2,500円\".",
    "Leave everything else as price has it: currency signs, decimal separators, thousands separators, spacing, and line breaks. When price spans multiple lines, keep each translated label on the same line as its own amount.",
    "When price contains nothing to translate and no numerals to rewrite, priceDisplay is simply the same text as price. That is a normal result, not a fallback.",
    "Do not add information from originalText, translatedText, nearby labels, or visual layout, and do not invent currency symbols, units, sizes, variants, or price labels.",
    "Leave priceDisplay empty only when price is empty.",
    "priceAmount: the same price as a plain number. Resolve the menu's own decimal and thousands convention, so a European \"1.234,50\" is 1234.5 and \"1,234.50\" is 1234.5. Use null when the row has no price or lists several prices such as size variants.",
    "currency: the ISO 4217 code for the menu's currency. Infer it from the language, place, and any visible signs. Use an empty string when unsure.",
    "locale: the BCP 47 tag for where the menu is from, such as ja-JP or de-DE. Use an empty string when unsure.",
    `note: write in ${targetLanguage}. Use an empty string unless OCR, visibility, truncation, row association, or price visibility is genuinely uncertain.`,
    "If the price appears covered, obscured, pasted over, cut off, or blocked, mention that in note.",
    "Do not use note for summaries, omissions, price explanations, or translation explanations.",
    "Do not invent menu items, descriptions, prices, sizes, or variants that are not visible.",
  ].join("\n");
}

function parseGeminiItems(payload) {
  const text = (payload?.candidates || [])
    .flatMap((candidate) => candidate?.content?.parts || [])
    .map((part) => part.text || "")
    .join("")
    .trim();

  if (!text) {
    throw new Error("Gemini returned an empty response.");
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("Gemini returned invalid JSON.");
  }

  return parseMenuData(data);
}

function normalizeItem(item) {
  const price = stringifyField(item?.price);
  const amount = Number(item?.priceAmount);

  return {
    translatedText: stringifyField(item?.translatedText),
    originalText: stringifyField(item?.originalText),
    price,
    priceDisplay: stringifyField(item?.priceDisplay) || price,
    priceAmount: Number.isFinite(amount) ? amount : null,
    note: stringifyField(item?.note),
  };
}

function stringifyField(value) {
  if (value === null || value === undefined) {
    return "";
  }

  return String(value).trim();
}

function estimateRequestBytes(entries) {
  const base64Bytes = entries.reduce((total, entry) => {
    return total + Math.ceil(entry.workingFile.size / 3) * 4;
  }, 0);

  return base64Bytes + 16 * 1024;
}

function updatePayloadMeter() {
  elements.compressAllButton.disabled = true;
  elements.compressAllButton.hidden = true;

  if (state.files.length === 0) {
    elements.payloadMeter.textContent = "";
    return;
  }

  const totalBytes = state.files.reduce((total, entry) => total + entry.workingFile.size, 0);
  const count = state.files.length;
  elements.payloadMeter.textContent = `${count} photo${count === 1 ? "" : "s"} · ${formatBytes(totalBytes)}`;

  updateCompressionControls();
}

function updateOversizePanel() {
  if (state.isSharedMode) {
    elements.oversizePanel.hidden = true;
    return;
  }

  const oversizedEntries = state.files.filter(isEntryOversized);

  if (state.files.length === 0 || oversizedEntries.length === 0) {
    elements.oversizePanel.hidden = true;
    return;
  }

  const safeCount = getMainTranslateEntries(state.files).filter((entry) => !isEntryOversized(entry)).length;

  elements.oversizePanel.hidden = false;
  elements.oversizeMessage.textContent = `${oversizedEntries.length} image${oversizedEntries.length === 1 ? "" : "s"} exceed the ${formatBytes(PAYLOAD_SAFETY_LIMIT_BYTES)} safe per-image request limit. Compress them, analyze only the safe images, or remove images.`;
  elements.batchButton.disabled = safeCount === 0 || state.isBusy;
  updateCompressionControls();
  elements.removeModeButton.disabled = state.isBusy;
}

async function compressEntries(entries) {
  const compressed = [];
  let compressedCount = 0;

  for (const entry of entries) {
    if (entry.wasCompressed) {
      compressed.push(entry);
      continue;
    }

    try {
      const workingFile = await compressImage(entry.workingFile, entry.name);

      if (workingFile.size >= entry.workingFile.size) {
        compressed.push(entry);
        continue;
      }

      compressedCount += 1;
      if (entry.previewUrl) {
        URL.revokeObjectURL(entry.previewUrl);
      }
      compressed.push({
        ...entry,
        workingFile,
        type: workingFile.type,
        previewUrl: URL.createObjectURL(workingFile),
        status: "idle",
        results: [],
        error: "",
        wasCompressed: true,
      });
    } catch {
      compressed.push(entry);
    }
  }

  if (compressedCount === 0) {
    setStatus("This browser could not make the selected images smaller. Try analyzing safe images or removing images.", "error");
  }

  return compressed;
}

async function compressImage(file, originalName) {
  const bitmap = await loadBitmap(file);
  const maxDimension = 1800;
  const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext("2d");
  context.drawImage(bitmap, 0, 0, width, height);

  const blob = await canvasToBlob(canvas, "image/jpeg", 0.78);

  if (typeof bitmap.close === "function") {
    bitmap.close();
  }

  const fallbackName = originalName.replace(/\.[^.]+$/, "") || "menu";
  return new File([blob], `${fallbackName}-compressed.jpg`, { type: "image/jpeg" });
}

function loadBitmap(file) {
  if ("createImageBitmap" in window) {
    return createImageBitmap(file);
  }

  return new Promise((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(file);

    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("This browser could not decode the image for compression."));
    };
    image.src = url;
  });
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
          return;
        }

        reject(new Error("Image compression failed."));
      },
      type,
      quality,
    );
  });
}

function fileToBase64(file) {
  return fileToDataUrl(file).then((value) => {
    const commaIndex = value.indexOf(",");
    return commaIndex >= 0 ? value.slice(commaIndex + 1) : value;
  });
}

function fileToArrayBuffer(file) {
  if (!(file instanceof Blob)) {
    return Promise.resolve(null);
  }

  if (photoBytesCache.has(file)) {
    return photoBytesCache.get(file);
  }

  const promise = new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const buffer = reader.result;

      if (!buffer) {
        reject(new Error(`Could not read ${file.name || "image"}.`));
        return;
      }

      resolve(buffer);
    };
    reader.onerror = () => reject(new Error(`Could not read ${file.name || "image"}.`));
    reader.readAsArrayBuffer(file);
  });

  photoBytesCache.set(file, promise);
  promise.catch(() => photoBytesCache.delete(file));

  return promise;
}

function fileToDataUrl(file) {
  if (photoDataUrlCache.has(file)) {
    return Promise.resolve(photoDataUrlCache.get(file));
  }

  if (photoDataUrlPromiseCache.has(file)) {
    return photoDataUrlPromiseCache.get(file);
  }

  const promise = new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const value = String(reader.result || "");
      photoDataUrlCache.set(file, value);
      resolve(value);
    };
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });

  photoDataUrlPromiseCache.set(file, promise);

  promise.catch(() => {
    photoDataUrlPromiseCache.delete(file);
  });

  return promise;
}

function dataUrlToFile(dataUrl, name, type) {
  const [header, data] = String(dataUrl || "").split(",");

  if (!header || !data || !header.startsWith("data:")) {
    return null;
  }

  try {
    const mimeType = header.match(/^data:([^;]+)/)?.[1] || type || "application/octet-stream";
    const binary = atob(data);
    const bytes = new Uint8Array(binary.length);

    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }

    return new File([bytes], name || "menu-image", { type: type || mimeType });
  } catch {
    return null;
  }
}

function getTargetLanguageConfig() {
  return TARGET_LANGUAGE_BY_CODE[elements.targetLanguage.value] || TARGET_LANGUAGE_BY_CODE["zh-TW"];
}

function getSelectedTargetLanguage() {
  const storedLanguage = localStorage.getItem(TARGET_LANGUAGE_STORAGE_KEY);
  return Object.hasOwn(TARGET_LANGUAGE_BY_CODE, storedLanguage) ? storedLanguage : "zh-TW";
}

function setSelectedTargetLanguage(language) {
  const nextLanguage = Object.hasOwn(TARGET_LANGUAGE_BY_CODE, language) ? language : "zh-TW";
  localStorage.setItem(TARGET_LANGUAGE_STORAGE_KEY, nextLanguage);
}

function getFileType(file) {
  if (file.type) {
    return file.type;
  }

  const extension = file.name.split(".").pop()?.toLowerCase();
  const extensionTypes = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    webp: "image/webp",
    heic: "image/heic",
    heif: "image/heif",
  };

  return extensionTypes[extension] || "";
}

function createId() {
  if (crypto.randomUUID) {
    return crypto.randomUUID();
  }

  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function setBusy(isBusy) {
  state.isBusy = isBusy;
  elements.analyzeButton.disabled = isBusy;
  elements.clearButton.disabled = isBusy;
  elements.apiKey.disabled = isBusy;
  elements.apiKeyButton.disabled = isBusy;
  elements.targetLanguage.disabled = isBusy || state.isSharedMode;
  elements.imageInput.disabled = isBusy;
  elements.progressBar.hidden = !isBusy;

  if (!isBusy) {
    updateProgress(0);
  }

  renderFiles();
  renderResults();
  renderCart();
  updateCompressionControls();
  updateOversizePanel();
}

function updateCompressionControls() {
  const canCompress = state.files.some((entry) => !entry.wasCompressed);
  elements.compressAllButton.disabled = true;
  elements.compressAllButton.hidden = true;
  elements.compressButton.disabled = state.isBusy || !canCompress;
}

function setStatus(message, type = "") {
  elements.statusMessage.textContent = message;
  elements.statusMessage.className = `status-message${type ? ` ${type}` : ""}`;
}

function updateProgress(value) {
  const percent = Math.max(0, Math.min(100, Math.round(value * 100)));
  elements.progressFill.style.width = `${percent}%`;
}

function setCopyButtonSuccess(button, timerKey, resetIconClass = "fa-regular fa-copy") {
  const icon = button.querySelector("i");

  if (!icon) {
    return;
  }

  window.clearTimeout(state[timerKey]);
  icon.className = "fa-solid fa-check";
  button.classList.add("is-success");

  state[timerKey] = window.setTimeout(() => {
    icon.className = resetIconClass;
    button.classList.remove("is-success");
  }, 1100);
}

async function copyResultsText() {
  if (!hasAnyResults()) {
    return;
  }

  const text = formatResultsCopyText();

  if (!text) {
    return;
  }

  try {
    await navigator.clipboard.writeText(text);
    setCopyButtonSuccess(elements.copyButton, "copyResetTimer");
    setStatus("Results copied.", "success");
  } catch {
    setStatus("Could not copy results to the clipboard.", "error");
  }
}

async function copyOrderText() {
  if (state.cart.length === 0) {
    return;
  }

  const text = formatOrderCopyText();

  if (!text) {
    return;
  }

  try {
    await navigator.clipboard.writeText(text);
    setCopyButtonSuccess(elements.orderCopyButton, "orderCopyResetTimer");
    setStatus("Order copied.", "success");
  } catch {
    setStatus("Could not copy order to the clipboard.", "error");
  }
}

function formatResultsCopyText() {
  return state.files
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => entry.results.length > 0)
    .map(({ entry, index }) => formatImageResultsCopyText(entry, index))
    .filter(Boolean)
    .join("\n\n");
}

function formatImageResultsCopyText(entry, index) {
  const items = entry.results.map(formatResultItemCopyText).filter(Boolean);

  if (items.length === 0) {
    return "";
  }

  return [`📜 Image ${index + 1}`, items.map((item) => `👉 ${item}`).join("\n\n")].join("\n");
}

function formatResultItemCopyText(item) {
  const translatedText = stringifyField(item.translatedText);
  const originalText = stringifyField(item.originalText);
  const price = getDisplayPrice(item);
  const lines = [];

  if (translatedText) {
    lines.push(translatedText);
  }

  if (originalText && normalizeCopyText(originalText) !== normalizeCopyText(translatedText)) {
    lines.push(originalText);
  }

  if (price) {
    lines.push(`💵 ${price}`);
  }

  return lines.join("\n");
}

function formatOrderCopyText() {
  const items = state.cart.map(formatOrderItemCopyText).filter(Boolean);

  if (items.length === 0) {
    return "";
  }

  const itemCount = getCartItemCount();
  const total = calculateCartTotal();
  const itemCountText = `${itemCount} item${itemCount === 1 ? "" : "s"}`;
  const summary = total ? `💸 Total is ${formatCartAmount(total)}\n💸 ${itemCountText}` : `💸 ${itemCountText}`;
  const itemBlocks = items.map((item) => `👉 ${item}`);

  return [summary, itemBlocks.join("\n\n")].join("\n\n");
}

function formatOrderItemCopyText(item) {
  const originalText = stringifyField(item.originalText);
  const translatedText = stringifyField(item.translatedText);
  const primaryText = translatedText || originalText || "Menu item";
  const lineAmount = formatOrderItemCopyAmount(item);
  const lines = [primaryText];

  if (originalText && normalizeCopyText(originalText) !== normalizeCopyText(primaryText)) {
    lines.push(originalText);
  }

  lines.push(`×${item.quantity}`);

  if (lineAmount) {
    lines.push(`💵 ${lineAmount}`);
  }

  return lines.join("\n");
}

function formatOrderItemCopyAmount(item) {
  const rawPrice = getDisplayPrice(item);

  if (!rawPrice) {
    return "";
  }

  const price = parseCartPrice(rawPrice);

  if (!price) {
    return item.quantity > 1 ? `${rawPrice} x ${item.quantity}` : rawPrice;
  }

  const totalAmount = formatCartAmount({
    ...price,
    amount: price.amount * item.quantity,
  });

  if (item.quantity <= 1) {
    return totalAmount;
  }

  return `${totalAmount} (${formatCartAmount(price)} x ${item.quantity})`;
}

function normalizeCopyText(value) {
  return String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }

  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** index;
  const precision = value >= 10 || index === 0 ? 0 : 1;
  return `${value.toFixed(precision)} ${units[index]}`;
}

function parseMenuData(data) {
  if (!data || !Array.isArray(data.items)) {
    throw new Error("Menu JSON does not contain an items array.");
  }

  return {
    items: data.items
      .filter((item) => item && typeof item === "object" && !Array.isArray(item))
      .map(normalizeItem)
      .filter((item) => item.translatedText || item.originalText),
    currency: stringifyField(data.currency),
    locale: stringifyField(data.locale),
  };
}

function hasSharedMenuHash(hash = window.location.hash) {
  return String(hash || "").startsWith(SHARED_MENU_HASH_PREFIX);
}

function handleHashChange() {
  syncApiKeyFromHash();

  if (hasSharedMenuHash()) {
    loadSharedMenuFromHash({ fromHashChange: true });
  }
}

async function saveLocalSnapshotBeforeSwitch() {
  if (state.isRestoringPhotos || state.isSharedMode) {
    return;
  }

  writeUploadedPhotoSessionSnapshotSync();
  await Promise.allSettled([
    saveUploadedPhotos(),
    saveProcessedResults(),
    saveCartSnapshot(),
  ]);
}

async function loadSharedMenuFromHash({ fromHashChange = false } = {}) {
  const hash = window.location.hash;

  if (!hasSharedMenuHash(hash)) {
    return;
  }

  try {
    const { tabs, skippedCount, lang } = await decodeSharedMenuHash(hash);

    if (fromHashChange && !state.isSharedMode && state.files.length > 0) {
      await saveLocalSnapshotBeforeSwitch();
    }

    enterSharedMode(tabs, hash, lang);

    if (skippedCount > 0) {
      setStatus(`Shared menu opened (${skippedCount} invalid item${skippedCount === 1 ? "" : "s"} skipped).`, "error");
    } else {
      setStatus("");
    }
  } catch (error) {
    const message = error?.message || "Shared menu link could not be read.";

    if (!fromHashChange && !state.isSharedMode) {
      renderFiles();
      renderResults();
      renderCart();
      updateOversizePanel();
      await restoreUploadedPhotos();
    }

    setStatus(message, "error");
    await showAppAlert("Could not open shared menu", message);
  }
}

function enterSharedMode(tabs, hash, lang = "") {
  revokePreviewUrls(state.files);
  disconnectSwipeHintObserver();
  closeOrderModal();
  closeImageViewer();
  closeKeyModal();
  resetShareCache();

  state.isSharedMode = true;
  state.files = tabs.map((tab, index) => ({
    id: `shared-${index}`,
    file: null,
    name: `Page ${index + 1}`,
    type: "",
    originalSize: 0,
    workingFile: null,
    previewUrl: "",
    status: "done",
    results: tab.items,
    currency: tab.currency,
    locale: tab.locale,
    error: "",
    shouldSuggestCompression: false,
    compressionSuggestionShown: true,
    wasCompressed: false,
    processingModelLabel: "",
  }));
  state.cart = [];
  state.activeImageId = state.files[0]?.id || "";
  state.renderedResultsKey = "";
  state.renderedResultsRef = null;
  state.shareUrl = `${window.location.origin}${window.location.pathname}${window.location.search}${hash}`;
  updateFlatResults();

  syncSharedModeUi();
  setReadonlyTargetLanguage(lang);
  renderFiles();
  renderResults();
  renderCart();
  updateOversizePanel();
}

async function exitSharedMode() {
  if (!state.isSharedMode) {
    return;
  }

  const nextUrl = `${window.location.pathname}${window.location.search}`;
  window.history.replaceState(null, "", nextUrl);

  state.isSharedMode = false;
  state.files = [];
  state.results = [];
  state.cart = [];
  state.activeImageId = "";
  state.renderedResultsKey = "";
  state.renderedResultsRef = null;
  resetShareCache();

  syncSharedModeUi();
  clearReadonlyTargetLanguage();
  setStatus("");
  renderFiles();
  renderResults();
  renderCart();
  updateOversizePanel();
  await restoreUploadedPhotos();
}

function syncSharedModeUi() {
  const isShared = state.isSharedMode;
  document.body.classList.toggle("is-shared-mode", isShared);
  elements.apiKeyButton.hidden = isShared;
  elements.newMenuButton.hidden = !isShared;
  elements.uploadSurface.hidden = isShared;
  elements.targetLanguage.disabled = isShared;
}

function serializeShareMenuItem(item) {
  const serialized = {};
  const originalText = stringifyField(item?.originalText);
  const translatedText = stringifyField(item?.translatedText);
  const price = stringifyField(item?.price);
  const priceDisplay = stringifyField(item?.priceDisplay);
  const note = stringifyField(item?.note);

  if (originalText) {
    serialized.originalText = originalText;
  }

  if (translatedText) {
    serialized.translatedText = translatedText;
  }

  if (priceDisplay) {
    serialized.priceDisplay = priceDisplay;
  }

  // Keep OCR price only when it differs from priceDisplay (or priceDisplay is empty)
  // so the note popup's original price row works without duplicating identical values.
  if (price && (!priceDisplay || normalizeCopyText(price) !== normalizeCopyText(priceDisplay))) {
    serialized.price = price;
  }

  if (note) {
    serialized.note = note;
  }

  return serialized;
}

async function buildSharedMenuUrl(doneEntries) {
  const payload = {
    v: SHARED_MENU_VERSION,
    lang: elements.targetLanguage.value,
    tabs: doneEntries.map((entry) => ({
      items: entry.results.map(serializeShareMenuItem),
    })),
  };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  const compressedBytes = await compressBytesGzip(jsonBytes);
  const encoded = bytesToBase64Url(compressedBytes);
  return `${window.location.origin}${window.location.pathname}${window.location.search}${SHARED_MENU_HASH_PREFIX}${SHARED_MENU_VERSION}.${encoded}`;
}

function resetShareCache() {
  state.shareBuildToken += 1;
  state.shareUrl = "";
  state.shareSourceIds = [];
  state.shareSourceRefs = [];
  state.shareUrlPromise = null;
}

function doesShareCacheMatch(entries) {
  if (entries.length !== state.shareSourceRefs.length) {
    return false;
  }

  return entries.every((entry, index) => {
    return (
      entry.id === state.shareSourceIds[index] &&
      entry.results === state.shareSourceRefs[index]
    );
  });
}

function prepareShareUrl() {
  if (state.isSharedMode) {
    state.shareUrl = window.location.href;
    state.shareUrlPromise = Promise.resolve(state.shareUrl);
    return state.shareUrlPromise;
  }

  const doneEntries = state.files.filter((entry) => entry.status === "done" && entry.results.length > 0);

  if (doneEntries.length === 0) {
    resetShareCache();
    return Promise.resolve("");
  }

  if (doesShareCacheMatch(doneEntries)) {
    return state.shareUrlPromise || Promise.resolve(state.shareUrl);
  }

  state.shareBuildToken += 1;
  const token = state.shareBuildToken;
  state.shareSourceIds = doneEntries.map((entry) => entry.id);
  state.shareSourceRefs = doneEntries.map((entry) => entry.results);
  state.shareUrl = "";

  const promise = buildSharedMenuUrl(doneEntries)
    .then((url) => {
      if (state.shareBuildToken !== token) {
        return "";
      }

      state.shareUrl = url;
      return url;
    })
    .catch((error) => {
      if (state.shareBuildToken === token) {
        state.shareUrl = "";
        state.shareSourceIds = [];
        state.shareSourceRefs = [];
        state.shareUrlPromise = null;
        console.warn("Could not prepare share URL.", error);
      }
      return "";
    });

  state.shareUrlPromise = promise;
  return promise;
}

async function ensureShareUrl() {
  const url = await prepareShareUrl();

  if (!url) {
    setStatus("This browser could not create a share link.", "error");
  }

  return url;
}

async function handleShareClick() {
  if (!hasAnyResults()) {
    return;
  }

  let shareUrl = state.shareUrl;
  let awaited = false;

  if (!shareUrl) {
    awaited = true;
    shareUrl = await ensureShareUrl();
  }

  if (!shareUrl) {
    return;
  }

  if (typeof navigator.share === "function") {
    try {
      await navigator.share({
        title: "Menual",
        url: shareUrl,
      });
      return;
    } catch (error) {
      if (error?.name === "AbortError") {
        return;
      }

      if (!awaited && error?.name !== "NotAllowedError") {
        console.warn("Could not open native share sheet.", error);
      }
    }
  }

  try {
    await navigator.clipboard.writeText(shareUrl);
    setShareButtonSuccess();
    setStatus("Share link copied.", "success");
  } catch {
    setStatus("Could not share or copy link. Please try again.", "error");
  }
}

function setShareButtonSuccess() {
  const icon = elements.shareButton?.querySelector(".material-symbols-outlined");

  if (!icon) {
    return;
  }

  window.clearTimeout(state.shareResetTimer);
  icon.textContent = "check";
  elements.shareButton.classList.add("is-success");

  state.shareResetTimer = window.setTimeout(() => {
    icon.textContent = "share";
    elements.shareButton.classList.remove("is-success");
  }, 1100);
}

async function decodeSharedMenuHash(hash) {
  const rawHash = String(hash || "");

  if (!rawHash.startsWith(SHARED_MENU_HASH_PREFIX)) {
    throw new Error("Shared menu link format is invalid.");
  }

  const value = rawHash.slice(SHARED_MENU_HASH_PREFIX.length);
  const dotIndex = value.indexOf(".");

  if (dotIndex <= 0) {
    throw new Error("Shared menu link is missing a version.");
  }

  const version = value.slice(0, dotIndex);
  const encodedPayload = value.slice(dotIndex + 1);

  if (version !== String(SHARED_MENU_VERSION)) {
    throw new Error(`Unsupported shared menu version: ${version}.`);
  }

  let jsonText;
  try {
    const compressedBytes = base64UrlToBytes(encodedPayload);
    const jsonBytes = await decompressBytesGzip(compressedBytes);
    jsonText = new TextDecoder("utf-8", { fatal: true }).decode(jsonBytes);
  } catch {
    throw new Error("Shared menu link is incomplete or corrupted.");
  }

  let payload;
  try {
    payload = JSON.parse(jsonText);
  } catch {
    throw new Error("Shared menu data is not valid JSON.");
  }

  if (!payload || payload.v !== SHARED_MENU_VERSION || !Array.isArray(payload.tabs)) {
    throw new Error("Shared menu data format is invalid.");
  }

  const tabs = [];
  let skippedCount = 0;

  payload.tabs.forEach((tab) => {
    try {
      const parsed = parseMenuData(tab);
      if (parsed.items.length === 0) {
        skippedCount += 1;
        return;
      }

      skippedCount += Math.max(0, tab.items.length - parsed.items.length);
      tabs.push(parsed);
    } catch {
      skippedCount += 1;
    }
  });

  if (tabs.length === 0) {
    throw new Error("Shared menu link contains no valid items.");
  }

  const lang =
    typeof payload.lang === "string" && Object.hasOwn(TARGET_LANGUAGE_BY_CODE, payload.lang)
      ? payload.lang
      : "";

  return { tabs, skippedCount, lang };
}

async function compressBytesGzip(bytes) {
  if (typeof CompressionStream !== "function") {
    throw new Error("This browser does not support menu sharing.");
  }

  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"));
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}

async function decompressBytesGzip(bytes) {
  if (typeof DecompressionStream !== "function") {
    throw new Error("This browser cannot open shared menu links.");
  }

  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}

function bytesToBase64Url(bytes) {
  const chunkSize = 0x8000;
  let binary = "";

  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }

  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(value) {
  if (!value || !/^[A-Za-z0-9_-]+$/.test(value) || value.length % 4 === 1) {
    throw new Error("Shared menu link is corrupted.");
  }

  const paddingLength = (4 - (value.length % 4)) % 4;
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(paddingLength);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

function setReadonlyTargetLanguage(langCode) {
  const select = elements.targetLanguage;
  select.querySelector("[data-shared-placeholder]")?.remove();

  if (langCode && Object.hasOwn(TARGET_LANGUAGE_BY_CODE, langCode)) {
    select.value = langCode;
    return;
  }

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "—";
  placeholder.dataset.sharedPlaceholder = "true";
  select.append(placeholder);
  select.value = "";
}

function clearReadonlyTargetLanguage() {
  elements.targetLanguage.querySelector("[data-shared-placeholder]")?.remove();
  elements.targetLanguage.value = getSelectedTargetLanguage();
}
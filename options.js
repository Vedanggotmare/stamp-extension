// Stamp — options page logic

const DEFAULTS = { subfolder: "stamps", showPrice: true, defaultStyle: "vintage" };

const $sub = document.getElementById("subfolder");
const $price = document.getElementById("showPrice");
const $preview = document.getElementById("preview");
const $ok = document.getElementById("ok");

// Clean a folder string the same way content.js does, for the live preview.
function cleanFolder(s) {
  return (s || "")
    .replace(/[<>:"|?*\\]+/g, "")
    .replace(/^\/+|\/+$/g, "")
    .replace(/\/{2,}/g, "/")
    .trim();
}

function updatePreview() {
  const f = cleanFolder($sub.value) || "stamps";
  $preview.textContent = "Downloads / " + f.replace(/\//g, " / ");
}

function load() {
  chrome.storage.local.get(DEFAULTS, (s) => {
    $sub.value = s.subfolder;
    $price.checked = s.showPrice;
    const radio = document.querySelector(`input[name="style"][value="${s.defaultStyle}"]`);
    if (radio) radio.checked = true;
    updatePreview();
  });
}

$sub.addEventListener("input", updatePreview);

document.getElementById("save").addEventListener("click", () => {
  const styleEl = document.querySelector('input[name="style"]:checked');
  const settings = {
    subfolder: cleanFolder($sub.value) || "stamps",
    showPrice: $price.checked,
    defaultStyle: styleEl ? styleEl.value : "vintage"
  };
  chrome.storage.local.set(settings, () => {
    $sub.value = settings.subfolder;
    updatePreview();
    $ok.classList.add("show");
    setTimeout(() => $ok.classList.remove("show"), 1400);
  });
});

load();

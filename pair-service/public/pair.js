// The phone side of pairing: find the TV's pairing from the QR link (kept in
// the address's #fragment, so it never reaches server logs) or a typed code,
// then sign in, or give an API key, to pair it.

const elements = {
  code: document.getElementById("code"),
  deviceCode: document.getElementById("device-code"),
  deviceName: document.getElementById("device-name"),
  done: document.getElementById("done"),
  doneMessage: document.getElementById("done-message"),
  find: document.getElementById("find"),
  findForm: document.getElementById("find-form"),
  keyForm: document.getElementById("key-form"),
  passwordForm: document.getElementById("password-form"),
  signIn: document.getElementById("sign-in"),
  status: document.getElementById("status")
};

let lookup = null;

function show(section) {
  for (const name of ["find", "signIn", "done"]) {
    elements[name].hidden = elements[name] !== section;
  }
}

function setStatus(message, state = "idle") {
  elements.status.textContent = message;
  elements.status.dataset.state = state;
}

async function post(path, body) {
  const response = await fetch(`api/${path}`, {
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
    method: "POST"
  });
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || "Something went wrong. Try again.");
  }

  return data;
}

async function openPairing(nextLookup) {
  setStatus("Finding your TV…");

  try {
    const pairing = await post("link", nextLookup);

    lookup = nextLookup;
    elements.deviceName.textContent = pairing.deviceName;
    elements.deviceCode.textContent = pairing.code;
    setStatus("");
    show(elements.signIn);
  } catch (error) {
    setStatus(error.message, "error");
    show(elements.find);
  }
}

async function submit(form, body) {
  const button = form.querySelector("button");

  button.disabled = true;
  setStatus("Pairing…");

  try {
    const result = await post("approve", { ...lookup, ...body });

    elements.doneMessage.textContent = result.userName
      ? `${result.deviceName} is now connected to Immich as ${result.userName}.`
      : `${result.deviceName} is now connected to Immich.`;
    setStatus("");
    show(elements.done);
  } catch (error) {
    setStatus(error.message, "error");
  } finally {
    button.disabled = false;
  }
}

elements.findForm.addEventListener("submit", (event) => {
  event.preventDefault();
  void openPairing({ code: elements.code.value });
});

elements.passwordForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const data = new FormData(elements.passwordForm);
  void submit(elements.passwordForm, { email: data.get("email"), password: data.get("password") });
});

elements.keyForm.addEventListener("submit", (event) => {
  event.preventDefault();
  void submit(elements.keyForm, { apiKey: new FormData(elements.keyForm).get("apiKey").trim() });
});

// Opens the pairing in the address's #t=… link, or asks for a code. Runs
// again when a link arrives in a page that is already open.
function start() {
  const token = new URLSearchParams(location.hash.slice(1)).get("t");

  // Forget the link in the address bar, so it isn't kept in history.
  history.replaceState(null, "", location.pathname);

  if (token) {
    void openPairing({ token });
  } else if (!lookup) {
    show(elements.find);
  }
}

window.addEventListener("hashchange", start);
start();

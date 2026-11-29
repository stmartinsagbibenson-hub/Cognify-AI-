
const byId = (id) => document.getElementById(id);

let viewer = null;
let pricing = null;
let schoolWorkspace = null;

const path = window.location.pathname;

async function api(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...options,
    headers: {
      Accept: "application/json",
      ...(options.headers || {}),
    },
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    const error = new Error(
      result.error || "Cognify couldn't complete that request."
    );
    error.status = response.status;
    throw error;
  }

  return result;
}

function adminApi(url, options = {}) {
  return api(url, options);
}

function jsonOptions(method, body) {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

function showNotice(message, tone = "info") {
  const region = byId("billingNotice");
  if (!region) return;

  region.textContent = message;
  region.className =
    "billing-notice" + (tone === "info" ? "" : " " + tone);
  region.hidden = !message;
}

function money(value, currency = "NGN") {
  const amount = Number(value || 0);

  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(amount);
}

function date(value) {
  if (!value || !Number.isFinite(Date.parse(value))) {
    return "Not available";
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
  }).format(new Date(value));
}

function statusLabel(value) {
  const labels = {
    active: "Active",
    "non-renewing": "Ends after this period",
    attention: "Payment needs attention",
    inactive: "No active subscription",
    expired: "Expired",
    cancelled: "Cancelled",
    completed: "Completed",
    refunded: "Refunded",
    pending: "Pending",
    suspended: "Suspended",
    deactivated: "Deactivated",
  };

  return (
    labels[String(value || "").toLowerCase()] ||
    String(value || "Pending").replaceAll("_", " ")
  );
}

function textCell(primary, secondary) {
  const cell = document.createElement("td");
  const strong = document.createElement("strong");

  strong.textContent = primary || "—";
  cell.append(strong);

  if (secondary) {
    const small = document.createElement("small");
    small.textContent = secondary;
    cell.append(small);
  }

  return cell;
}

function plainCell(value) {
  const cell = document.createElement("td");
  cell.textContent = value || "—";
  return cell;
}

function makeFeature(label) {
  const li = document.createElement("li");
  li.textContent = label;
  return li;
}

function setRouteView() {
  const schoolRoute =
    path === "/subscription" &&
    window.location.hash === "#schoolWorkspace";

  const page =
    path === "/admin"
      ? "adminPage"
      : path === "/subscription"
        ? schoolRoute
          ? "schoolPage"
          : "subscriptionPage"
        : path.startsWith("/payment/")
          ? "paymentPage"
          : "pricingPage";

  if (byId(page)) byId(page).hidden = false;

  document
    .querySelector(
      `[data-nav-${page.replace("Page", "").toLowerCase()}]`
    )
    ?.classList.add("active");

  document.title =
    path === "/admin"
      ? "Cognify admin"
      : schoolRoute
        ? "School workspace · Cognify"
        : path === "/subscription"
          ? "Membership & Billing · Cognify"
          : path.startsWith("/payment/")
            ? "Payment confirmation · Cognify"
            : "Cognify plans";
}

/* --------------------------------------------------
   PRICING AND INDIVIDUAL SUBSCRIPTION
-------------------------------------------------- */

function renderPricing(config) {
  pricing = config;

  const accountType = viewer?.accountType || "individual";
  const schoolAdmin = accountType === "school_admin";

  const freeCard = byId("individualFreePlanCard");
  const premiumCard = byId("individualPremiumPlanCard");
  const schoolCard = byId("schoolPremiumPlusPlanCard");
  const pricingGrid = document.querySelector("#pricingPage .pricing-grid");

  if (freeCard) freeCard.hidden = schoolAdmin;
  if (premiumCard) premiumCard.hidden = schoolAdmin;
  if (schoolCard) schoolCard.hidden = !!viewer && !schoolAdmin;

  if (pricingGrid) {
    pricingGrid.dataset.planView = schoolAdmin ? "school" : "individual";
  }

  const schoolButton = byId("schoolPlanButton");
  if (schoolButton) {
    schoolButton.href = schoolAdmin
      ? "/subscription#schoolWorkspace"
      : "/?signup=1&next=%2Fsubscription%23schoolWorkspace";
  }

  byId("premiumPrice").textContent = money(
    config.premiumPriceNgn
  );

  byId("freeFeatureList").replaceChildren(
    ...config.freeFeatures.map(makeFeature)
  );

  byId("premiumFeatureList").replaceChildren(
    ...config.premiumFeatures.map(makeFeature)
  );

  const button = byId("upgradeButton");

  if (!viewer) {
    button.textContent = "Sign in to upgrade";
    button.disabled = false;
  } else if (viewer.billing?.plan === "premium") {
    button.textContent = "Manage my subscription";
    button.disabled = false;
  } else if (!config.paymentConfigured) {
    button.textContent = "Checkout is being set up";
    button.disabled = true;
  }

  const freeButton = byId("freePlanButton");

  if (viewer) {
    freeButton.textContent =
      viewer.billing?.plan === "free"
        ? "Your current plan"
        : "Free plan";

    freeButton.href =
      viewer.billing?.plan === "premium"
        ? "/subscription"
        : "/";
  } else {
    freeButton.href = "/?signup=1&next=%2Fpricing";
  }
}

function dateRow(label, value) {
  const row = document.createElement("div");

  const name = document.createElement("span");
  name.textContent = label;

  const time = document.createElement("strong");
  time.textContent = value;

  row.append(name, time);

  return row;
}

function renderSubscription(billing) {
  if (!viewer) {
    byId("currentPlanName").textContent = "Sign in required";

    byId("subscriptionDescription").textContent =
      "Sign in to see your plan, usage, and receipts.";

    byId("subscriptionUpgrade").textContent = "Go to sign in";
    byId("subscriptionUpgrade").href = "/?signup=0";

    byId("subscriptionUsage").replaceChildren();
    byId("subscriptionDates").replaceChildren();

    byId("paymentHistory").textContent =
      "Sign in to view your payment history.";

    return;
  }

  const premium = billing.plan === "premium";

  byId("currentPlanName").textContent =
    premium ? "Premium" : "Free";

  const status = byId("subscriptionStatus");

  status.textContent = billing.suspended
    ? "Access paused"
    : statusLabel(
        premium ? billing.subscriptionStatus : "inactive"
      );

  status.className =
    "status-pill " +
    (billing.suspended
      ? "status-attention"
      : premium
        ? billing.subscriptionStatus === "attention"
          ? "status-attention"
          : "status-active"
        : "status-free");

  byId("subscriptionDescription").textContent = billing.suspended
    ? billing.suspensionReason ||
      "Your Cognify access has been paused by an administrator."
    : premium
      ? "You have full access to Cognify's AI learning features."
      : "Your account is on the free plan. Upgrade any time for unlimited AI learning.";

  const usage = byId("subscriptionUsage");

  const usedTile = document.createElement("div");
  usedTile.className = "usage-tile";

  const usedLabel = document.createElement("span");
  usedLabel.textContent = "AI sessions used";

  const usedValue = document.createElement("strong");
  usedValue.textContent = premium
    ? String(billing.usageUsed) + " this period"
    : billing.usageUsed + " / " + billing.usageLimit;

  usedTile.append(usedLabel, usedValue);

  const remainingTile = document.createElement("div");
  remainingTile.className = "usage-tile";

  const remainingLabel = document.createElement("span");
  remainingLabel.textContent = premium
    ? "Plan access"
    : "Free sessions left";

  const remainingValue = document.createElement("strong");
  remainingValue.textContent = premium
    ? "Unlimited"
    : String(billing.usageRemaining);

  remainingTile.append(remainingLabel, remainingValue);

  usage.replaceChildren(usedTile, remainingTile);

  const dates = byId("subscriptionDates");
  dates.replaceChildren();

  if (premium) {
    dates.append(
      dateRow(
        billing.cancelAtPeriodEnd ? "Access ends" : "Next renewal",
        date(billing.subscriptionExpiresAt)
      )
    );

    dates.append(
      dateRow("Started", date(billing.subscriptionStartedAt))
    );
  } else {
    dates.append(
      dateRow("Usage resets", date(billing.usageResetAt))
    );

    dates.append(
      dateRow(
        "Premium price",
        pricing
          ? money(pricing.premiumPriceNgn) + " / month"
          : "Loading…"
      )
    );
  }

  byId("subscriptionUpgrade").textContent = premium
    ? "View plan details"
    : "Upgrade to Premium";

  byId("subscriptionUpgrade").href = "/pricing";

  const cancel = byId("cancelSubscription");

  cancel.hidden =
    !premium ||
    billing.cancelAtPeriodEnd ||
    !billing.subscriptionExpiresAt;

  byId("cancelNote").hidden =
    !premium || !billing.cancelAtPeriodEnd;
}

function renderPayments(
  items,
  target = byId("paymentHistory")
) {
  target.replaceChildren();

  if (!items?.length) {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = "No payments yet.";
    target.append(empty);
    return;
  }

  for (const payment of items) {
    const row = document.createElement("div");
    row.className = "payment-row";

    const amount = document.createElement("strong");
    amount.textContent = money(
      Number(payment.amountMinor) / 100,
      payment.currency
    );

    const created = document.createElement("span");
    created.textContent = date(
      payment.paidAt || payment.createdAt
    );

    const status = document.createElement("span");
    status.className =
      "payment-status " +
      (payment.status === "succeeded"
        ? "succeeded"
        : ["failed", "refunded"].includes(payment.status)
          ? payment.status
          : "");

    status.textContent = statusLabel(payment.status);

    row.append(amount, created, status);
    target.append(row);
  }
}

async function loadSubscription() {
  if (!viewer) {
    renderSubscription(null);
    return;
  }

  const [status, history] = await Promise.all([
    api("/api/billing/status"),
    api("/api/billing/history"),
  ]);

  viewer.billing = status.billing;

  renderSubscription(status.billing);
  renderPayments(history.payments);
}

/* --------------------------------------------------
   PREMIUM PLUS SCHOOL WORKSPACE
-------------------------------------------------- */

function showSchoolPanel(panelId) {
  const panels = [
    "schoolSetupPanel",
    "schoolAdminDashboard",
    "schoolStudentDashboard",
  ];

  for (const id of panels) {
    const panel = byId(id);
    if (panel) panel.hidden = id !== panelId;
  }
}

function renderSchoolWorkspace(workspace) {
  schoolWorkspace = workspace;

  byId("schoolDashboardName").textContent =
    workspace.schoolName || "School workspace";

  const subscription = workspace.subscription || {};

  byId("schoolSubscriptionStatus").textContent =
    statusLabel(subscription.status || workspace.status);

  byId("schoolActiveStudents").textContent =
    String(workspace.activeStudents ?? 0);

  byId("schoolAnnualPrice").textContent = money(
    workspace.annualPriceNgn || 75000
  );

  byId("schoolExpiryDate").textContent = date(
    subscription.expiresAt
  );

  const limit = Number(workspace.studentLimit || 50);
  const active = Number(workspace.activeStudents || 0);
  const percentage = Math.min(
    100,
    limit ? (active / limit) * 100 : 0
  );

  const capacityBar = byId("schoolCapacityBar");

  if (capacityBar) {
    capacityBar.style.width = percentage + "%";
    capacityBar.setAttribute(
      "aria-valuenow",
      String(active)
    );
  }

  const checkoutButton = byId("schoolCheckoutButton");

  if (checkoutButton) {
    const activeSubscription = [
      "active",
      "non-renewing",
      "attention",
    ].includes(subscription.status);

    checkoutButton.hidden = activeSubscription;
    checkoutButton.disabled = false;
    checkoutButton.textContent =
      subscription.status === "expired"
        ? "Renew Premium Plus"
        : "Subscribe for ₦75,000/year";
  }
}

async function loadSchoolStudents() {
  const result = await api("/api/schools/students");

  if (result.workspace) {
    renderSchoolWorkspace(result.workspace);
  }

  renderSchoolStudents(result.students || []);
}

function renderSchoolStudents(students) {
  const table = byId("schoolStudentsTable");
  if (!table) return;

  table.replaceChildren();

  if (!students.length) {
    table.append(
      emptyTableRow(
        5,
        "No student accounts yet. Create your first student account above."
      )
    );
    return;
  }

  for (const student of students) {
    const row = document.createElement("tr");

    row.append(textCell(student.name, student.email));
    row.append(plainCell(statusLabel(student.status)));

    const progress = student.progress || {};
    const quiz = progress.quiz || {};

    row.append(
      plainCell(
        `${quiz.correct || 0}/${quiz.answered || 0} correct`
      )
    );

    row.append(
      plainCell(
        `${progress.completedLessons || 0} lessons`
      )
    );

    row.append(
      plainCell(date(student.lastActiveAt))
    );

    const actions = document.createElement("td");
    actions.className = "school-student-actions";

    const accessButton = document.createElement("button");
    accessButton.type = "button";
    accessButton.className = "table-action";
    accessButton.textContent =
      student.status === "active" ? "Deactivate" : "Activate";

    accessButton.addEventListener("click", () =>
      updateSchoolStudent(
        student,
        student.status === "active"
          ? "deactivate"
          : "activate"
      )
    );

    const resetButton = document.createElement("button");
    resetButton.type = "button";
    resetButton.className = "table-action";
    resetButton.textContent = "Reset password";

    resetButton.addEventListener("click", () =>
      resetSchoolStudentPassword(student)
    );

    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "table-action suspend";
    removeButton.textContent = "Remove";

    removeButton.addEventListener("click", () =>
      removeSchoolStudent(student)
    );

    actions.append(
      accessButton,
      resetButton,
      removeButton
    );

    row.append(actions);
    table.append(row);
  }
}

async function loadSchoolActivity() {
  const result = await api("/api/schools/activity");
  const target = byId("schoolActivityList");

  if (!target) return;

  target.replaceChildren();

  const activities = result.activity || [];

  if (!activities.length) {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = "Student activity will appear here.";
    target.append(empty);
    return;
  }

  for (const item of activities) {
    const entry = document.createElement("div");
    entry.className = "school-activity-item";

    const heading = document.createElement("strong");
    heading.textContent =
      item.studentName || item.studentEmail || "Student";

    const description = document.createElement("p");
    description.textContent =
      item.details || statusLabel(item.activityType);

    const timestamp = document.createElement("small");
    timestamp.textContent = date(item.createdAt);

    entry.append(heading, description, timestamp);
    target.append(entry);
  }
}

async function loadSchoolDashboard() {
  const result = await api("/api/schools/status");

  if (result.role === "admin" && result.workspace) {
    showSchoolPanel("schoolAdminDashboard");
    renderSchoolWorkspace(result.workspace);

    await Promise.all([
      loadSchoolStudents(),
      loadSchoolActivity(),
    ]);

    return;
  }

  if (result.role === "student" && result.school) {
    showSchoolPanel("schoolStudentDashboard");

    byId("schoolStudentSchoolName").textContent =
      result.school.schoolName || "Your school";

    byId("schoolStudentAccessStatus").textContent =
      statusLabel(result.school.memberStatus);

    byId("schoolStudentAccessMessage").textContent =
      result.school.workspaceStatus === "active" &&
      result.school.memberStatus === "active"
        ? "Your school's Premium Plus subscription gives you access to Cognify's AI learning features."
        : "Your school workspace is currently unavailable. Contact your school administrator.";

    return;
  }

  showSchoolPanel("schoolSetupPanel");
}

function showSchoolCredentials(name, email, password) {
  const panel = byId("schoolStudentCredentials");
  if (!panel) return;

  const details = byId("schoolCredentialsDetails");

  details.replaceChildren();

  const heading = document.createElement("strong");
  heading.textContent = "Student login credentials";

  const nameLine = document.createElement("p");
  nameLine.textContent = "Name: " + name;

  const emailLine = document.createElement("p");
  emailLine.textContent = "Email: " + email;

  const passwordLine = document.createElement("p");
  passwordLine.textContent = "Temporary password: " + password;

  details.append(
    heading,
    nameLine,
    emailLine,
    passwordLine
  );

  panel.hidden = false;

  const copyButton = byId("copySchoolCredentials");

  if (copyButton) {
    copyButton.onclick = async () => {
      const credentials =
        `Cognify student login\n` +
        `Name: ${name}\n` +
        `Email: ${email}\n` +
        `Temporary password: ${password}\n` +
        `Login: ${window.location.origin}/`;

      try {
        await navigator.clipboard.writeText(credentials);
        showNotice("Student credentials copied.", "success");
      } catch {
        showNotice(
          "Copy was blocked by your browser. Select and copy the credentials manually.",
          "error"
        );
      }
    };
  }
}

async function createSchoolStudent(event) {
  event.preventDefault();

  const button = event.currentTarget.querySelector(
    'button[type="submit"]'
  );

  const name = byId("schoolStudentName").value.trim();
  const email = byId("schoolStudentEmail").value.trim();

  if (!name || !email) {
    showNotice("Enter the student's name and email.", "error");
    return;
  }

  button.disabled = true;
  button.textContent = "Creating account…";

  try {
    const result = await api(
      "/api/schools/students",
      jsonOptions("POST", { name, email })
    );

    showSchoolCredentials(
      result.student.name,
      result.student.email,
      result.temporaryPassword
    );

    byId("schoolStudentForm").reset();

    await loadSchoolStudents();

    showNotice(
      "Student account created. Copy the temporary password and share it securely with the student.",
      "success"
    );
  } catch (error) {
    showNotice(error.message, "error");
  } finally {
    button.disabled = false;
    button.textContent = "Create student account";
  }
}

async function updateSchoolStudent(student, action) {
  const confirmation =
    action === "deactivate"
      ? `Deactivate ${student.name}'s access?`
      : `Reactivate ${student.name}'s access?`;

  if (!window.confirm(confirmation)) return;

  try {
    await api(
      "/api/schools/students/" +
        encodeURIComponent(student.id) +
        "/access",
      jsonOptions("POST", { action })
    );

    await loadSchoolStudents();

    showNotice(
      action === "activate"
        ? "Student access restored."
        : "Student access deactivated.",
      "success"
    );
  } catch (error) {
    showNotice(error.message, "error");
  }
}

async function resetSchoolStudentPassword(student) {
  if (
    !window.confirm(
      `Generate a new temporary password for ${student.name}?`
    )
  ) {
    return;
  }

  try {
    const result = await api(
      "/api/schools/students/" +
        encodeURIComponent(student.id) +
        "/reset-password",
      jsonOptions("POST", {})
    );

    showSchoolCredentials(
      student.name,
      student.email,
      result.temporaryPassword
    );

    showNotice(
      "New temporary password generated. Share it securely with the student.",
      "success"
    );
  } catch (error) {
    showNotice(error.message, "error");
  }
}

async function removeSchoolStudent(student) {
  if (
    !window.confirm(
      `Remove ${student.name} from this school workspace? Their individual Cognify account will remain available.`
    )
  ) {
    return;
  }

  try {
    await api(
      "/api/schools/students/" +
        encodeURIComponent(student.id),
      { method: "DELETE" }
    );

    await loadSchoolStudents();

    showNotice(
      "Student removed from the school workspace.",
      "success"
    );
  } catch (error) {
    showNotice(error.message, "error");
  }
}

async function createSchoolWorkspace(event) {
  event.preventDefault();

  const button = event.currentTarget.querySelector(
    'button[type="submit"]'
  );

  const schoolName = byId("schoolName").value.trim();

  if (!schoolName) {
    showNotice("Enter your school or organisation name.", "error");
    return;
  }

  button.disabled = true;
  button.textContent = "Creating workspace…";

  try {
    const result = await api(
      "/api/schools/workspace",
      jsonOptions("POST", { schoolName })
    );

    renderSchoolWorkspace(result.workspace);
    showSchoolPanel("schoolAdminDashboard");

    await Promise.all([
      loadSchoolStudents(),
      loadSchoolActivity(),
    ]);

    showNotice(
      "Your school workspace has been created.",
      "success"
    );
  } catch (error) {
    showNotice(error.message, "error");
  } finally {
    button.disabled = false;
    button.textContent = "Create school workspace";
  }
}

async function startSchoolCheckout() {
  const button = byId("schoolCheckoutButton");

  if (!viewer) {
    window.location.assign(
      "/?signup=0&next=%2Fsubscription"
    );
    return;
  }

  button.disabled = true;
  button.textContent = "Opening secure checkout…";

  try {
    const result = await api(
      "/api/schools/checkout",
      jsonOptions("POST", {})
    );

    if (!result.authorizationUrl) {
      throw new Error(
        "Paystack did not return a checkout link. Please try again."
      );
    }

    window.location.assign(result.authorizationUrl);
  } catch (error) {
    showNotice(error.message, "error");
    button.disabled = false;
    button.textContent = "Subscribe for ₦75,000/year";
  }
}

/* --------------------------------------------------
   GLOBAL ADMIN DASHBOARD
-------------------------------------------------- */

function emptyTableRow(span, message) {
  const row = document.createElement("tr");
  const cell = document.createElement("td");

  cell.colSpan = span;
  cell.textContent = message;
  cell.className = "empty-state";

  row.append(cell);

  return row;
}

function renderAdmin(data) {
  byId("adminGate").hidden = true;
  byId("adminDenied").hidden = true;
  byId("adminContent").hidden = false;

  byId("adminFreeLimit").value =
    data.settings.freeUsageLimit;

  byId("adminPremiumPrice").value =
    data.settings.premiumPriceNgn;

  byId("userCount").textContent =
    String(data.users.length) + " accounts";

  const users = byId("usersTable");
  users.replaceChildren();

  for (const user of data.users) {
    const row = document.createElement("tr");

    row.append(textCell(user.name, user.email));
    row.append(plainCell(user.plan.toUpperCase()));

    row.append(
      plainCell(
        user.plan === "premium"
          ? String(user.usageUsed) + " used"
          : user.usageUsed +
              " / " +
              data.settings.freeUsageLimit
      )
    );

    row.append(plainCell(statusLabel(user.subscriptionStatus)));

    row.append(
      plainCell(user.suspendedAt ? "Paused" : "Active")
    );

    const actionCell = document.createElement("td");

    const action = document.createElement("button");
    action.className =
      "table-action " +
      (user.suspendedAt ? "restore" : "suspend");

    action.textContent = user.suspendedAt
      ? "Restore"
      : "Suspend";

    action.addEventListener("click", () =>
      changeUserAccess(user)
    );

    actionCell.append(action);
    row.append(actionCell);
    users.append(row);
  }

  const subscriptions = byId("subscriptionsTable");
  subscriptions.replaceChildren();

  for (const item of data.activeSubscriptions) {
    const row = document.createElement("tr");

    row.append(textCell(item.name, item.email));
    row.append(plainCell(statusLabel(item.status)));

    row.append(
      plainCell(
        money(
          Number(item.amountMinor) / 100,
          item.currency
        ) + " / month"
      )
    );

    row.append(plainCell(date(item.expiresAt)));
    subscriptions.append(row);
  }

  if (!data.activeSubscriptions.length) {
    subscriptions.append(
      emptyTableRow(4, "No active subscriptions yet.")
    );
  }

  const payments = byId("adminPaymentsTable");
  payments.replaceChildren();

  for (const item of data.payments) {
    const row = document.createElement("tr");

    row.append(textCell(item.name, item.email));
    row.append(plainCell(item.reference));

    row.append(
      plainCell(
        money(
          Number(item.amountMinor) / 100,
          item.currency
        )
      )
    );

    row.append(plainCell(statusLabel(item.status)));
    row.append(plainCell(date(item.paidAt || item.createdAt)));

    payments.append(row);
  }

  if (!data.payments.length) {
    payments.append(
      emptyTableRow(5, "No payment records yet.")
    );
  }
}

async function changeUserAccess(user) {
  const action = user.suspendedAt ? "restore" : "suspend";

  let reason = "";

  if (action === "suspend") {
    reason =
      window.prompt(
        "Why is this account being paused?",
        "Manually paused by an administrator."
      ) || "";
  }

  if (action === "suspend" && !reason.trim()) return;

  try {
    await adminApi(
      "/api/admin/users/" +
        encodeURIComponent(user.id) +
        "/access",
      jsonOptions("POST", { action, reason })
    );

    await loadAdmin();

    showNotice(
      action === "suspend"
        ? "Account access paused."
        : "Account access restored.",
      "success"
    );
  } catch (error) {
    showNotice(error.message, "error");
  }
}

async function loadAdmin() {
  try {
    renderAdmin(await adminApi("/api/admin/overview"));
  } catch (error) {
    byId("adminContent").hidden = true;
    byId("adminGate").hidden = false;

    byId("adminDenied").textContent =
      error.status === 403
        ? "Sign in with the configured admin account, then unlock the control room."
        : error.message;

    byId("adminDenied").hidden = false;
  }
}

/* --------------------------------------------------
   PAYMENT CONFIRMATION
-------------------------------------------------- */

function setPaymentResult(state, message) {
  const icon = byId("paymentResultIcon");
  const title = byId("paymentResultTitle");
  const description = byId("paymentResultMessage");
  const action = byId("paymentResultAction");
  const retry = byId("paymentRetryLink");

  icon.className =
    "payment-result-icon" +
    (state === "success"
      ? " success"
      : state === "failure"
        ? " failed"
        : "");

  icon.textContent =
    state === "success"
      ? "✓"
      : state === "failure"
        ? "!"
        : "…";

  title.textContent =
    state === "success"
      ? "Payment confirmed"
      : state === "failure"
        ? "Payment not completed"
        : "Checking your payment";

  description.textContent = message;

  action.hidden = state !== "success";
  retry.hidden = state !== "failure";
}

async function pollPaymentPage(reference, failurePage) {
  if (failurePage) {
    setPaymentResult(
      "failure",
      "Your payment was not completed. You can return to the plans page and try again."
    );
    return;
  }

  setPaymentResult(
    "pending",
    "We're waiting for Paystack's signed confirmation before changing your plan."
  );

  for (let attempt = 0; attempt < 24; attempt += 1) {
    try {
      // Check Premium Plus school checkout first.
      const schoolResult = await api(
        "/api/schools/checkout-status?reference=" +
          encodeURIComponent(reference)
      ).catch(() => null);

      const schoolSubscription =
        schoolResult?.workspace?.subscription;

      if (
        schoolSubscription &&
        ["active", "non-renewing"].includes(
          schoolSubscription.status
        )
      ) {
        setPaymentResult(
          "success",
          "Your Premium Plus payment has been confirmed. Your school workspace is now active."
        );

        byId("paymentResultAction").href =
          "/subscription?schoolPayment=success";

        byId("paymentResultAction").textContent =
          "Open school dashboard";

        return;
      }

      if (
        schoolResult?.status === "failed" ||
        schoolResult?.status === "review_required"
      ) {
        setPaymentResult(
          "failure",
          "The school payment could not be confirmed. Please contact Cognify support if you were charged."
        );
        return;
      }

      // If this is not a school checkout, check individual Premium.
      const result = await api(
        "/api/billing/checkout-status?reference=" +
          encodeURIComponent(reference)
      );

      if (
        result.status === "succeeded" &&
        result.billing?.plan === "premium"
      ) {
        setPaymentResult(
          "success",
          "Your payment has been confirmed by Paystack and Premium is active on your account."
        );

        byId("paymentResultAction").href =
          "/subscription?payment=success";

        byId("paymentResultAction").textContent =
          "Open subscription settings";

        return;
      }

      if (result.status === "failed") {
        window.location.replace(
          "/payment/failure?reference=" +
            encodeURIComponent(reference)
        );
        return;
      }

      if (result.status === "review_required") {
        setPaymentResult(
          "failure",
          "Paystack reported an amount that needs review. Premium was not enabled. Please contact Cognify support."
        );
        return;
      }
    } catch (error) {
      if (error.status === 401) {
        setPaymentResult(
          "pending",
          "Sign in to confirm your payment. Premium will remain locked until Cognify verifies it."
        );

        const link = byId("paymentRetryLink");

        link.href =
          "/?signup=0&next=" +
          encodeURIComponent(
            window.location.pathname +
              window.location.search
          );

        link.textContent = "Sign in to continue";
        link.hidden = false;

        return;
      }
    }

    await new Promise((resolve) =>
      setTimeout(resolve, 2200)
    );
  }

  setPaymentResult(
    "pending",
    "Your payment is still being confirmed. Refresh in a moment or open your subscription settings."
  );

  byId("paymentResultAction").hidden = false;
  byId("paymentResultAction").textContent =
    "Open subscription settings";

  byId("paymentResultAction").href = "/subscription";
}

/* --------------------------------------------------
   INITIALIZATION
-------------------------------------------------- */

async function initialize() {
  setRouteView();

  try {
    const [config, session] = await Promise.all([
      api("/api/billing/pricing"),
      api("/api/auth/session"),
    ]);

          viewer = session.profile;

      const accountType = viewer?.accountType || "individual";
      const isSchoolAccount = ["school_admin", "school_student"].includes(accountType);

      if (
        path === "/subscription" &&
        isSchoolAccount &&
        window.location.hash !== "#schoolWorkspace"
      ) {
        window.location.replace("/subscription#schoolWorkspace");
        return;
      }

      if (
        path === "/subscription" &&
        !isSchoolAccount &&
        window.location.hash === "#schoolWorkspace"
      ) {
        window.location.replace("/subscription");
        return;
      }

      if (path === "/pricing" && accountType === "school_student") {
        window.location.replace("/subscription#schoolWorkspace");
        return;
      }

      const pricingNav = document.querySelector("[data-nav-pricing]");
      const subscriptionNav = document.querySelector("[data-nav-subscription]");
      const schoolNav = document.querySelector("[data-nav-school]");

      if (pricingNav) pricingNav.hidden = accountType === "school_student";
      if (subscriptionNav) subscriptionNav.hidden = isSchoolAccount;
      if (schoolNav) schoolNav.hidden = !isSchoolAccount;

      renderPricing(config);

    byId("adminPage").hidden = path !== "/admin";

    const adminNav = document.querySelector(
      "[data-nav-admin]"
    );

    if (adminNav) {
      adminNav.hidden = !viewer?.billing?.isAdmin;
    }

    byId("adminEmail").value = viewer?.email || "";

    if (path === "/subscription") {
      const isSchoolAccount = ["school_admin", "school_student"].includes(
        viewer?.accountType
      );

      if (isSchoolAccount) {
        await loadSchoolDashboard();
      } else {
        await loadSubscription();
      }
    }

    if (path === "/admin") {
      await loadAdmin();
    }

    const query = new URLSearchParams(
      window.location.search
    );

    if (
      path === "/payment/success" &&
      query.get("reference")
    ) {
      await pollPaymentPage(query.get("reference"), false);
    }

    if (
      path === "/payment/success" &&
      !query.get("reference")
    ) {
      setPaymentResult(
        "pending",
        "We could not find a checkout reference. Open subscription settings to check your account."
      );
    }

    if (
      path === "/payment/failure" &&
      query.get("reference")
    ) {
      await pollPaymentPage(query.get("reference"), true);
    }

    if (
      path === "/payment/failure" &&
      !query.get("reference")
    ) {
      setPaymentResult(
        "failure",
        "Your payment was not completed. You can return to the plans page and try again."
      );
    }

    if (query.get("payment") === "success") {
      showNotice(
        "Your Premium subscription is active.",
        "success"
      );
    }

    if (query.get("schoolPayment") === "success") {
      showNotice(
        "Your Premium Plus school subscription is active.",
        "success"
      );

      if (path === "/subscription" && viewer) {
        await loadSchoolDashboard();
      }
    }

    if (query.get("limit") === "reached") {
      showNotice(
        "You've reached your free AI limit for this period. Upgrade to keep learning with full access."
      );
    }
  } catch (error) {
    showNotice(
      error.message ||
        "Cognify could not load your billing details.",
      "error"
    );
  }
}

/* --------------------------------------------------
   EXISTING INDIVIDUAL PREMIUM ACTIONS
-------------------------------------------------- */

byId("upgradeButton").addEventListener(
  "click",
  async () => {
    if (!viewer) {
      window.location.assign(
        "/?signup=0&next=%2Fpricing"
      );
      return;
    }

    if (viewer.billing?.plan === "premium") {
      window.location.assign("/subscription");
      return;
    }

    const button = byId("upgradeButton");

    button.disabled = true;
    button.textContent = "Opening secure checkout…";

    try {
      const result = await api(
        "/api/billing/checkout",
        jsonOptions("POST", {})
      );

      window.location.assign(result.authorizationUrl);
    } catch (error) {
      showNotice(error.message, "error");

      button.disabled = false;
      button.textContent = "Upgrade to Premium ↗";
    }
  }
);

byId("cancelSubscription").addEventListener(
  "click",
  async () => {
    if (
      !window.confirm(
        "Cancel the next renewal? Your Premium access will stay on until the current paid period ends."
      )
    ) {
      return;
    }

    const button = byId("cancelSubscription");

    button.disabled = true;
    button.textContent = "Cancelling…";

    try {
      const result = await api(
        "/api/billing/cancel",
        jsonOptions("POST", {})
      );

      viewer.billing = result.billing;

      renderSubscription(result.billing);

      showNotice(
        "Your subscription will not renew. Premium stays available until " +
          date(result.billing.subscriptionExpiresAt) +
          ".",
        "success"
      );
    } catch (error) {
      showNotice(error.message, "error");

      button.disabled = false;
      button.textContent = "Cancel renewal";
    }
  }
);

/* --------------------------------------------------
   GLOBAL ADMIN ACTIONS
-------------------------------------------------- */

byId("adminKeyForm").addEventListener(
  "submit",
  async (event) => {
    event.preventDefault();

    const button = event.currentTarget.querySelector(
      'button[type="submit"]'
    );

    const keyField = byId("adminKey");

    button.disabled = true;

    try {
      await api(
        "/api/admin/unlock",
        jsonOptions("POST", { key: keyField.value })
      );

      keyField.value = "";

      await loadAdmin();
    } catch (error) {
      keyField.value = "";

      byId("adminDenied").textContent = error.message;
      byId("adminDenied").hidden = false;
    } finally {
      button.disabled = false;
    }
  }
);

byId("adminSettingsForm").addEventListener(
  "submit",
  async (event) => {
    event.preventDefault();

    const button = event.currentTarget.querySelector(
      'button[type="submit"]'
    );

    button.disabled = true;

    try {
      const result = await adminApi(
        "/api/admin/settings",
        jsonOptions("POST", {
          freeUsageLimit: Number(
            byId("adminFreeLimit").value
          ),
          premiumPriceNgn: Number(
            byId("adminPremiumPrice").value
          ),
        })
      );

      pricing = result.settings;

      showNotice(
        "Plan settings saved. New Premium checkouts will use the updated price.",
        "success"
      );

      await loadAdmin();
    } catch (error) {
      showNotice(error.message, "error");
    } finally {
      button.disabled = false;
    }
  }
);

/* --------------------------------------------------
   SCHOOL WORKSPACE ACTIONS
-------------------------------------------------- */

byId("schoolWorkspaceForm")?.addEventListener(
  "submit",
  createSchoolWorkspace
);

byId("schoolStudentForm")?.addEventListener(
  "submit",
  createSchoolStudent
);

byId("schoolCheckoutButton")?.addEventListener(
  "click",
  startSchoolCheckout
);

byId("refreshSchoolStudents")?.addEventListener(
  "click",
  async () => {
    try {
      await Promise.all([
        loadSchoolStudents(),
        loadSchoolActivity(),
      ]);

      showNotice("School dashboard refreshed.", "success");
    } catch (error) {
      showNotice(error.message, "error");
    }
  }
);

initialize();

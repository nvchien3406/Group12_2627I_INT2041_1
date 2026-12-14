// Client gọi các API xác thực (Module 2), cấu hình cử chỉ (Module 3), ghi chú & kho tài liệu (Module 4).

async function extractErrorMessage(response) {
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  const detail = data?.detail;
  return typeof detail === "string"
    ? detail
    : Array.isArray(detail) && detail[0]?.msg
      ? detail[0].msg
      : `Yêu cầu thất bại (HTTP ${response.status}).`;
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    headers: {
      ...(typeof options.body === "string" ? {"Content-Type": "application/json"} : {}),
      ...(options.headers || {}),
    },
    ...options,
  });
  if (!response.ok) {
    const error = new Error(await extractErrorMessage(response));
    error.status = response.status;
    throw error;
  }
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export class AccountClient {
  me() {
    return requestJson("/api/auth/me");
  }

  register({username, password, display_name}) {
    return requestJson("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({username, password, display_name: display_name || null}),
    });
  }

  login({username, password, remember_me = false}) {
    return requestJson("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({username, password, remember_me: Boolean(remember_me)}),
    });
  }

  logout() {
    return requestJson("/api/auth/logout", {method: "POST"});
  }

  getPreferences() {
    return requestJson("/api/me/preferences");
  }

  updatePreferences(updates) {
    return requestJson("/api/me/preferences", {
      method: "PUT",
      body: JSON.stringify(updates),
    });
  }

  resetPreferences() {
    return requestJson("/api/me/preferences/reset", {method: "POST"});
  }

  listDocuments() {
    return requestJson("/api/me/documents");
  }

  uploadDocument(bytesOrBlob, {name = "document.pdf", pageCount = 0} = {}) {
    const params = new URLSearchParams({
      name: String(name || "document.pdf"),
      page_count: String(Math.max(0, Number(pageCount) || 0)),
    });
    return requestJson(`/api/me/documents?${params.toString()}`, {
      method: "POST",
      headers: {"Content-Type": "application/pdf"},
      body: bytesOrBlob,
    });
  }

  async downloadDocumentBytes(documentId) {
    const response = await fetch(`/api/me/documents/${encodeURIComponent(documentId)}/file`, {
      credentials: "same-origin",
    });
    if (!response.ok) {
      const error = new Error(await extractErrorMessage(response));
      error.status = response.status;
      throw error;
    }
    return new Uint8Array(await response.arrayBuffer());
  }

  updateDocumentProgress(documentId, {last_page, page_count = null}) {
    const body = {last_page: Math.max(1, Number(last_page) || 1)};
    if (page_count != null && Number(page_count) > 0) body.page_count = Number(page_count);
    return requestJson(`/api/me/documents/${encodeURIComponent(documentId)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    });
  }

  deleteDocument(documentId) {
    return requestJson(`/api/me/documents/${encodeURIComponent(documentId)}`, {
      method: "DELETE",
    });
  }

  getNotes(documentId) {
    return requestJson(`/api/me/notes/${encodeURIComponent(documentId)}`);
  }

  saveNotes(documentId, {document_name = "", last_page = 1, pages = {}}) {
    return requestJson(`/api/me/notes/${encodeURIComponent(documentId)}`, {
      method: "PUT",
      body: JSON.stringify({document_name, last_page, pages}),
    });
  }

  deleteNotes(documentId) {
    return requestJson(`/api/me/notes/${encodeURIComponent(documentId)}`, {
      method: "DELETE",
    });
  }

  getSummaries(documentId) {
    return requestJson(`/api/me/summaries/${encodeURIComponent(documentId)}`);
  }

  saveSummaryPage(documentId, page, {bullets = [], summary = "", provider = "local", latency_ms = 0} = {}) {
    return requestJson(`/api/me/summaries/${encodeURIComponent(documentId)}/${Math.max(1, Number(page) || 1)}`, {
      method: "PUT",
      body: JSON.stringify({bullets, summary, provider, latency_ms}),
    });
  }

  deleteSummaryPage(documentId, page) {
    return requestJson(`/api/me/summaries/${encodeURIComponent(documentId)}/${Math.max(1, Number(page) || 1)}`, {
      method: "DELETE",
    });
  }

  clearSummaries(documentId) {
    return requestJson(`/api/me/summaries/${encodeURIComponent(documentId)}`, {
      method: "DELETE",
    });
  }
}

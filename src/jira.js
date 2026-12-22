// Thin Jira / JSM REST adapters. Everything runs as the app unless the name says AsUser.
import api, { route, getAppContext } from '@forge/api';

const H = { Accept: 'application/json', 'Content-Type': 'application/json' };
const app = () => api.asApp();

async function ok(res, what) {
  if (!res.ok) throw new Error(`${what}: ${res.status} ${(await res.text().catch(() => '')).slice(0, 300)}`);
  return res.status === 204 ? null : res.json();
}

export const adf = (text) => ({
  type: 'doc', version: 1,
  content: String(text).split('\n').map((line) => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })),
});

// Values the portal create panel saves with view.submit live under the app's UUID.
export const propertyKey = () => getAppContext().appAri.appId;

export async function getIssue(key) {
  const r = await ok(await app().requestJira(route`/rest/api/3/issue/${key}?fields=created,project,status,summary`), 'get issue');
  return { key: r.key, created: r.fields.created, projectKey: r.fields.project.key, summary: r.fields.summary, statusCategory: r.fields.status.statusCategory.key };
}

export async function getStatusCategory(key) {
  const res = await app().requestJira(route`/rest/api/3/issue/${key}?fields=status`);
  if (res.status === 404) return 'done';
  return (await ok(res, 'get status')).fields.status.statusCategory.key;
}

export async function getDararProperty(key) {
  const res = await app().requestJira(route`/rest/api/3/issue/${key}/properties/${propertyKey()}`);
  if (res.status === 404) return null;
  return (await ok(res, 'get property')).value;
}

export async function setDararProperty(key, value) {
  await ok(await app().requestJira(route`/rest/api/3/issue/${key}/properties/${propertyKey()}`, { method: 'PUT', headers: H, body: JSON.stringify(value) }), 'set property');
}

export async function publicComment(key, text) {
  const res = await app().requestJira(route`/rest/servicedeskapi/request/${key}/comment`, { method: 'POST', headers: H, body: JSON.stringify({ body: text, public: true }) });
  if (res.ok) return;
  // Platform comments are customer-visible by default on JSM requests.
  await ok(await app().requestJira(route`/rest/api/3/issue/${key}/comment`, { method: 'POST', headers: H, body: JSON.stringify({ body: adf(text) }) }), 'comment');
}

export async function internalComment(key, text) {
  await ok(await app().requestJira(route`/rest/api/3/issue/${key}/comment`, { method: 'POST', headers: H, body: JSON.stringify({ body: adf(text), properties: [{ key: 'sd.public.comment', value: { internal: true } }] }) }), 'internal comment');
}

async function issueTypeFor(projectKey) {
  const meta = await ok(await app().requestJira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`), 'issue types');
  const types = meta.issueTypes ?? meta.values ?? [];
  return types.find((t) => /^task$/i.test(t.name)) ?? types.find((t) => !t.subtask);
}

export async function createReview({ projectKey, summary, description, priority }) {
  const type = await issueTypeFor(projectKey);
  const base = { project: { key: projectKey }, issuetype: { id: type.id }, summary: summary.slice(0, 250) };
  const post = (fields) => app().requestJira(route`/rest/api/3/issue`, { method: 'POST', headers: H, body: JSON.stringify({ fields }) });
  // Create screens differ per project: drop optional fields until Jira accepts the issue.
  const attempts = [
    { ...base, description: adf(description), labels: ['darar-review'], ...(priority ? { priority: { name: priority } } : {}) },
    { ...base, description: adf(description) },
    base,
  ];
  let res;
  let used = 0;
  for (; used < attempts.length; used++) {
    res = await post(attempts[used]);
    if (res.ok) break;
    console.log(`Darar createReview retry: ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`);
  }
  if (!res.ok) throw new Error(`create review: ${res.status}`);
  const { key } = await res.json();
  if (used === attempts.length - 1) await internalComment(key, description); // description field not on this create screen
  return key;
}

export async function updateReview(key, { priority, comment }) {
  if (priority) await app().requestJira(route`/rest/api/3/issue/${key}`, { method: 'PUT', headers: H, body: JSON.stringify({ fields: { priority: { name: priority } } }) });
  if (comment) await internalComment(key, comment);
}

export async function link(reviewKey, requestKey) {
  await ok(await app().requestJira(route`/rest/api/3/issueLink`, { method: 'POST', headers: H, body: JSON.stringify({ type: { name: 'Relates' }, outwardIssue: { key: reviewKey }, inwardIssue: { key: requestKey } }) }), 'link');
}

export async function closeReview(key) {
  const { transitions } = await ok(await app().requestJira(route`/rest/api/3/issue/${key}/transitions`), 'transitions');
  const done = transitions.find((t) => t.to?.statusCategory?.key === 'done');
  if (done) await ok(await app().requestJira(route`/rest/api/3/issue/${key}/transitions`, { method: 'POST', headers: H, body: JSON.stringify({ transition: { id: done.id } }) }), 'transition');
}

export async function listDesks() {
  const r = await ok(await app().requestJira(route`/rest/servicedeskapi/servicedesk?limit=50`), 'service desks');
  return r.values.map((d) => ({ id: d.id, projectKey: d.projectKey, projectName: d.projectName }));
}

export async function listRequestTypes(deskId) {
  const r = await ok(await app().requestJira(route`/rest/servicedeskapi/servicedesk/${deskId}/requesttype?limit=100`), 'request types');
  return r.values.map((t) => ({ id: t.id, name: t.name, issueTypeId: t.issueTypeId }));
}

export async function createGaugeRequestType(deskId, projectKey) {
  const type = await issueTypeFor(projectKey);
  const r = await ok(await app().requestJira(route`/rest/servicedeskapi/servicedesk/${deskId}/requesttype`, {
    method: 'POST', headers: { ...H, 'X-ExperimentalApi': 'opt-in' },
    body: JSON.stringify({ issueTypeId: type.id, name: 'Gauge reading', description: 'Send a crack gauge reading or report danger', helpText: 'Scan the QR sticker on the gauge, or pick the gauge below.' }),
  }), 'create request type');
  return { id: r.id, name: r.name };
}

export async function createRequestAsUser({ deskId, requestTypeId, summary }) {
  const r = await ok(await api.asUser().requestJira(route`/rest/servicedeskapi/request`, { method: 'POST', headers: H, body: JSON.stringify({ serviceDeskId: deskId, requestTypeId, requestFieldValues: { summary } }) }), 'create request');
  return r.issueKey;
}

export async function userCan(permission, { issueKey, projectKey } = {}) {
  const q = issueKey ? route`/rest/api/3/mypermissions?permissions=${permission}&issueKey=${issueKey}` : projectKey
    ? route`/rest/api/3/mypermissions?permissions=${permission}&projectKey=${projectKey}` : route`/rest/api/3/mypermissions?permissions=${permission}`;
  const r = await ok(await api.asUser().requestJira(q), 'permissions');
  return Boolean(r.permissions?.[permission]?.havePermission);
}

export async function myName() {
  const r = await ok(await api.asUser().requestJira(route`/rest/api/3/myself`), 'myself');
  return r.displayName;
}

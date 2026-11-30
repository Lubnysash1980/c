const app = require("../bot_integration");
const axios = require("axios");

let server;
let baseUrl;

beforeAll((done) => {
  server = app.listen(0, "127.0.0.1", () => {
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    done();
  });
});

afterAll((done) => { server.close(done); });

test("health endpoint responds", async () => {
  const response = await axios.get(`${baseUrl}/health`);
  expect(response.status).toBe(200);
  expect(response.data.status).toBe("online");
});

test("command endpoint validates input", async () => {
  await expect(axios.post(`${baseUrl}/api/command`, {})).rejects.toMatchObject({
    response: { status: 400 },
  });
});

test("help command returns a generic command list", async () => {
  const response = await axios.post(`${baseUrl}/api/command`, { command: "help" });
  expect(response.status).toBe(200);
  expect(response.data.response).toContain("start");
});

test("protect response does not expose personal details", async () => {
  const response = await axios.post(`${baseUrl}/api/command`, { command: "protect" });
  expect(response.data.response).toContain("Персональні дані");
});

test("debt command does not return payment data", async () => {
  const response = await axios.post(`${baseUrl}/api/command`, { command: "debt" });
  expect(response.data.response).toContain("не обробляє платежі");
});

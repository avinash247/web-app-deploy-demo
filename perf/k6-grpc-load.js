import grpc from "k6/net/grpc";
import http from "k6/http";
import { check, sleep } from "k6";

const grpcClient = new grpc.Client();
grpcClient.load(["../protos"], "tasks/v1/tasks.proto");

const isSmoke = __ENV.K6_MODE === "smoke";

export const options = {
  stages: isSmoke
    ? [{ duration: "10s", target: 5 }]
    : [
        { duration: "10s", target: 10 },
        { duration: "20s", target: 25 },
        { duration: "10s", target: 0 },
      ],
  thresholds: {
    grpc_req_duration: ["p(95)<200"],
    http_req_duration: ["p(95)<300"],
    checks: ["rate>0.99"],
  },
};

const GRPC_ADDR = __ENV.GRPC_ADDR || "127.0.0.1:5055";
const API_HTTP_URL = __ENV.API_HTTP_URL || `http://${GRPC_ADDR}`;
const WEB_URL = __ENV.WEB_URL || "http://127.0.0.1:3000";
const AUTH_USERNAME = __ENV.K6_USERNAME || "admin";
const AUTH_PASSWORD = __ENV.K6_PASSWORD || "AdminPass123!";

export function setup() {
  const loginRes = http.post(
    `${API_HTTP_URL}/auth/login`,
    JSON.stringify({ username: AUTH_USERNAME, password: AUTH_PASSWORD }),
    { headers: { "Content-Type": "application/json" } }
  );

  check(loginRes, {
    "k6 login returns 200": (r) => r.status === 200,
    "k6 receives tasks_auth cookie": (r) => Boolean(r.cookies.tasks_auth && r.cookies.tasks_auth.length > 0),
  });

  const authCookie = loginRes.cookies.tasks_auth?.[0]?.value || "";
  return { cookieHeader: `tasks_auth=${authCookie}` };
}

export default function (data) {
  // 1. Check Next.js SSR route
  const webRes = http.get(WEB_URL);
  check(webRes, {
    "Next.js page returns 200": (r) => r.status === 200,
  });

  // 2. Check .NET 10 gRPC endpoint natively via k6/net/grpc with HttpOnly cookie metadata
  const params = { metadata: { cookie: data.cookieHeader } };

  grpcClient.connect(GRPC_ADDR, { plaintext: true });
  try {
    const createRes = grpcClient.invoke(
      "tasks.v1.TaskService/CreateTask",
      { title: `k6 load task ${__VU}-${__ITER}` },
      params
    );
    check(createRes, {
      "CreateTask status is OK": (r) => r && r.status === grpc.StatusOK,
    });

    const listRes = grpcClient.invoke(
      "tasks.v1.TaskService/ListTasks",
      { include_completed: true },
      params
    );
    check(listRes, {
      "ListTasks status is OK": (r) => r && r.status === grpc.StatusOK,
    });

    if (createRes?.message?.task?.id) {
      const delRes = grpcClient.invoke(
        "tasks.v1.TaskService/DeleteTask",
        { id: createRes.message.task.id },
        params
      );
      check(delRes, {
        "DeleteTask status is OK": (r) => r && r.status === grpc.StatusOK,
      });
    }
  } finally {
    grpcClient.close();
  }

  sleep(0.2);
}

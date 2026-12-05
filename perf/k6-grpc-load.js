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
const WEB_URL = __ENV.WEB_URL || "http://127.0.0.1:3000";

export default function () {
  // 1. Check Next.js SSR route
  const webRes = http.get(WEB_URL);
  check(webRes, {
    "Next.js page returns 200": (r) => r.status === 200,
  });

  // 2. Check .NET 10 gRPC endpoint natively via k6/net/grpc
  grpcClient.connect(GRPC_ADDR, { plaintext: true });
  try {
    const createRes = grpcClient.invoke("tasks.v1.TaskService/CreateTask", {
      title: `k6 load task ${__VU}-${__ITER}`,
    });
    check(createRes, {
      "CreateTask status is OK": (r) => r && r.status === grpc.StatusOK,
    });

    const listRes = grpcClient.invoke("tasks.v1.TaskService/ListTasks", {
      include_completed: true,
    });
    check(listRes, {
      "ListTasks status is OK": (r) => r && r.status === grpc.StatusOK,
    });

    if (createRes?.message?.task?.id) {
      const delRes = grpcClient.invoke("tasks.v1.TaskService/DeleteTask", {
        id: createRes.message.task.id,
      });
      check(delRes, {
        "DeleteTask status is OK": (r) => r && r.status === grpc.StatusOK,
      });
    }
  } finally {
    grpcClient.close();
  }

  sleep(0.2);
}

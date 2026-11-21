export const runningHubServerBaseUrl =
  process.env.NEXT_PUBLIC_SERVER_BASE_URL?.trim() || "http://localhost:3001";

export async function requestWorkflow<T>(
  token: string | undefined,
  path: string,
  body?: unknown,
): Promise<T> {
  if (!token) throw new Error("请先登录。");
  const response = await fetch(
    `${runningHubServerBaseUrl}/api/runninghub/${path}`,
    {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
  );
  const result = await response.json();
  if (!response.ok)
    throw Object.assign(new Error(result.message ?? "RunningHub 请求失败。"), {
      status: response.status,
    });
  return result;
}

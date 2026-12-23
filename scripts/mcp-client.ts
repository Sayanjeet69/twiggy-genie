import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";

export async function connect(
  url: URL,
  bearer: string,
  mode: "legacy" | "auto" = "auto",
) {
  if (
    url.pathname !== "/mcp" ||
    url.search ||
    url.hash ||
    url.username ||
    url.password ||
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname)
      ))
  )
    throw Error("Invalid MCP endpoint");
  const client = new Client(
    { name: "twiggy-check", version: "1.0.0" },
    { versionNegotiation: { mode }, logger: {} },
  );
  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: {
      headers: { Authorization: "Bearer " + bearer },
      redirect: "error",
    },
  });
  try {
    await client.connect(transport);
    return client;
  } catch (e) {
    await client.close();
    throw e;
  }
}

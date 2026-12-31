import type { RequestHandler } from "express";

const notFound: RequestHandler = (_request, response) => {
  response.status(404).json({ error: "Not found" });
};

export default notFound;

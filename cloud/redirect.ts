export default {
  fetch(request: Request) {
    const path = new URL(request.url).pathname;
    if (!["GET", "HEAD"].includes(request.method))
      return new Response("Use https://downloadlocal.pages.dev/", {
        status: 410,
      });
    return Response.redirect(
      "https://downloadlocal.pages.dev" +
        (path === "/still-photos.zip" ? path : "/"),
      302,
    );
  },
};

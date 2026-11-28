// Convex Auth: o próprio deployment emite os JWTs (JWT_PRIVATE_KEY/JWKS) e os valida aqui.
const authConfig = {
  providers: [
    {
      domain: process.env.CONVEX_SITE_URL,
      applicationID: "convex",
    },
  ],
};

export default authConfig;

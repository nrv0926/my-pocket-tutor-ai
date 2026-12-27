/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Nothing in this app uses next/image, so the image optimizer is switched
  // off. That is not tidiness: /_next/image exists in every Next app whether
  // or not it is used, it fetches and decodes files on request, and it is the
  // subject of two of the advisories still open against the 14.x line. With
  // this set the endpoint answers 404 before it reads a single parameter
  // (checked against `next start`). tests/securityPosture.test.ts fails if
  // someone adds next/image without revisiting this.
  images: { unoptimized: true },
  experimental: {
    // Server actions are stable in 14.x; explicit flag here for clarity.
    serverActions: { allowedOrigins: ["localhost:3000"] },
  },
};

export default nextConfig;

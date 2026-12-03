import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/network-lab")({
  beforeLoad: () => {
    throw redirect({ to: "/" });
  },
});

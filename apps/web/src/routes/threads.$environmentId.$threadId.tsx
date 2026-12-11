import { Navigate, createFileRoute } from "@tanstack/react-router";

// Open a copied thread link in the matching environment.
export const Route = createFileRoute("/threads/$environmentId/$threadId")({
  component: function ThreadLinkRedirect() {
    const params = Route.useParams();
    return <Navigate to="/$environmentId/$threadId" params={params} search replace />;
  },
});

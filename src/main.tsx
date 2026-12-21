import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
// Headline font for the Fact Finds section and client fact-find screens, bundled so no outside font request is made.
import "@fontsource-variable/archivo/index.css";
import "@fontsource-variable/fraunces/index.css";

createRoot(document.getElementById("root")!).render(<App />);

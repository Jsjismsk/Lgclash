import React from "react";
import ReactDOM from "react-dom/client";
import App from "@/App";
import DotGrid from "@/components/DotGrid";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <DotGrid
      className="app-background"
      dotSize={3}
      gap={19}
      baseColor="#cdd7e6"
      activeColor="#416ce5"
      shockRadius={340}
      clickShock
    />
    <App />
  </React.StrictMode>,
);

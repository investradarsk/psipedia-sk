import React from "react";
import { createRoot } from "react-dom/client";
import { AdminDogVoiceLab } from "../../../components/admin-dog-voice-lab";
createRoot(document.getElementById("root")!).render(
  <AdminDogVoiceLab publicBeta breeds={[{ id: 42, name: "Labrador" }]} />,
);

import { DogVoiceBody } from "../../../components/dog-voice-body";
import React from "react";
import { createRoot } from "react-dom/client";
import { AdminDogVoiceLab } from "../../../components/admin-dog-voice-lab";
createRoot(document.getElementById("root")!).render(
  <>
    {location.search.includes("body") ? (
      <DogVoiceBody />
    ) : (
      <AdminDogVoiceLab
        publicBeta={!location.search.includes("admin")}
        includeBody={location.search.includes("combined")}
        breeds={[{ id: 42, name: "Labrador" }]}
      />
    )}
  </>,
);

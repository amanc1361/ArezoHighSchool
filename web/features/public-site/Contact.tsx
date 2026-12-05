"use client";
import { useState } from "react";
import { useSiteContent } from "./ContentProvider";
export function Contact() {
  const content = useSiteContent();
  const [submitted, set] = useState(false);
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        e.currentTarget.reset();
        set(true);
      }}
    >
      <label>
        {content.texts.copy34.value}
        <input required name="name" />
      </label>
      <label>
        {content.texts.copy35.value}
        <input type="email" required name="email" />
      </label>
      <label>
        {content.texts.copy36.value}
        <textarea required name="message" />
      </label>
      <button className="btn primary">{content.texts.copy37.value}</button>
      {submitted && <p role="status">{content.texts.copy38.value}</p>}
    </form>
  );
}

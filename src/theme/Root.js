import React from "react";
import ContributeHost from "@site/src/components/ContributeHost";

// Wraps the whole site (Docusaurus swizzle). Hosts the Contribute editor so it
// stays mounted across layout changes; see src/components/ContributeHost.js.
export default function Root({ children }) {
  return (
    <>
      {children}
      <ContributeHost />
    </>
  );
}

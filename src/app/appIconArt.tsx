import React from "react";

/** The app icon: a bronze "G" in a ringed coin on ink, drawn for next/og at any size. */
export function AppIconArt({ size }: { size: number }) {
  const ring = Math.round(size * 0.035);
  return (
    <div
      style={{
        width: size,
        height: size,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "radial-gradient(circle at 50% 35%, #2a241a, #0b0c0e 72%)",
      }}
    >
      <div
        style={{
          width: size * 0.72,
          height: size * 0.72,
          borderRadius: "50%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          border: `${ring}px solid #8a6f45`,
          boxShadow: `inset 0 0 0 ${ring * 2}px #121316, inset 0 0 0 ${ring * 3}px rgba(200,163,107,.35)`,
          background: "radial-gradient(circle at 38% 30%, #3a3224, #15130f 75%)",
          color: "#e2c48f",
          fontSize: size * 0.4,
          fontFamily: "Georgia, serif",
          lineHeight: 1,
          paddingBottom: size * 0.03,
        }}
      >
        G
      </div>
    </div>
  );
}

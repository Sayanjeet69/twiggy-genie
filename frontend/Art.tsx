const paths = {
  northeast: "M6 18 18 6M7 6h11v11",
  plate: "M2 16h20m-19 0a9 9 0 0 1 18 0M6 20h12M12 7V4m-2 0h4",
  leaf: "M5 18Q-1 6 20 3q1 20-13 16m-4 2 12-12",
  spice:
    "M3 17c6 1 9-4 10-8q1-4 6-1c7 6-7 17-16 9Zm11-7q2 0 4-1l1 4m-1-6q0-4 3-4",
  stop: "M6 6h12v12H6z",
  moon: "M20.6 14.5A9 9 0 0 1 9.5 3.4a9 9 0 1 0 11.1 11.1Z",
  sun: "M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5",
  down: "m6 9 6 6 6-6",
  warning:
    "m10.3 4-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3l-8-14a2 2 0 0 0-3.4 0ZM12 9v4m0 4h.01",
  info: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 11v5m0-9h.01",
  check: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM7.5 12l3 3 6-6",
  discover:
    "M3 10h18M4 10v10h16V10M3 10l2-6h14l2 6M9 20v-6h6v6M9 4l-1 6m7-6 1 6",
  genie:
    "M10 3q0 8 8 9-8 1-8 9-1-8-8-9 7-1 8-9ZM19 2v6m-3-3h6m-3 11v5m-2.5-2.5h5",
  orders: "M5 21V3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2-3 2Zm4-12h6m-6 5h6",
  cart: "M4 7h16l1 14H3L4 7Zm4 2V6a4 4 0 0 1 8 0v3",
  mic: "M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0V5Zm-4 6a7 7 0 0 0 14 0m-7 7v4m-3 0h6",
  pin: "M20 10Q20 15 12 22 4 15 4 10a8 8 0 0 1 16 0Zm-5 0a3 3 0 1 0-6 0 3 3 0 0 0 6 0Z",
  user: "M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21v-2a8 6 0 0 1 16 0v2",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6",
  sound: "M3 9h4l5-5v16l-5-5H3Zm13 0q3 3 0 6m3-9q6 6 0 12",
  send: "M12 20V4m-7 7 7-7 7 7",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  filters:
    "M3 7h3m4 0h11M3 17h11m4 0h3M10 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm8 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
};
export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Mark() {
  return (
    <svg
      className="mark"
      aria-hidden="true"
      viewBox="0 0 44 44"
      fill="currentColor"
    >
      <path
        d="M3 32h38l-4 4H8zm2-3a17 15 0 0 1 34 0Zm5.4-3.5c2-5.4 6.3-8.2 12.6-9.3-7.1-.6-13.3 3.2-14.9 9.3Z"
        fillRule="evenodd"
      />
      <path d="M22 1q.5 8 8.5 8.5Q22.5 10 22 18q-.5-8-8.5-8.5Q21.5 9 22 1M33 4q0 4.5 4.5 4.5-4.5 0-4.5 4.5Q33 8.5 28.5 8.5 33 8.5 33 4" />
    </svg>
  );
}
export function Bag() {
  return (
    <svg
      viewBox="0 0 80 80"
      width="70"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      aria-hidden="true"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path fill="var(--tint)" d="M19 26h42l6 40H13Z" />
      <path d="M30 32v-9a10 10 0 0 1 20 0v9M32 47v2m16-2v2m-13 6q5 5 10 0M9 21l-5-4m9-3-2-6m56 12 5-6" />
    </svg>
  );
}

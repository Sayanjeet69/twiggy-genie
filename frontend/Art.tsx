const paths = {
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
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Bowl() {
  return (
    <svg aria-hidden="true" viewBox="0 0 260 183" fill="none" className="bowl">
      <ellipse cx="126" cy="163" rx="93" ry="8" fill="#e7dec8" />
      <g
        stroke="#203c32"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="3"
      >
        <path
          d="M106 49Q92 41 105 29T105 9M125 37Q115 30 126 19"
          strokeWidth="2"
        />
        <path d="M153 91 222 9M164 93 239 24" strokeWidth="6" />
        <path
          d="M153 91 222 9M164 93 239 24"
          strokeWidth="2"
          stroke="#e99852"
        />
        <ellipse cx="128" cy="94" rx="93" ry="23" fill="#fff8dd" />
        <path
          d="M67 91C46 89 35 58 41 48Q83 55 84 89M70 89Q61 62 77 43Q104 66 90 91"
          fill="#73a76c"
        />
        <path d="m48 59 23 30M78 56l4 25" strokeWidth="2" />
        <path
          d="M70 98C74 64 111 58 129 70C151 50 189 68 194 96"
          fill="#ffc852"
        />
        <path
          d="M83 93Q100 63 132 86M91 97Q114 73 146 97M127 75Q155 64 178 89M147 84Q165 83 171 99"
          strokeWidth="2"
        />
        <path
          d="M120 91C121 65 143 42 170 51C199 63 183 101 155 102Z"
          fill="#fffdf3"
        />
        <circle cx="156" cy="78" r="15" fill="#ffaf20" />
        <path
          d="M37 94Q126 118 219 94Q210 143 155 154L153 162H101L99 154Q46 142 37 94Z"
          fill="#ff713e"
        />
        <path
          d="M56 112Q122 130 202 112M74 133Q128 149 182 133"
          stroke="#fff2cf"
          strokeWidth="5"
        />
        <path
          d="M108 63l-8-9m11 4 7-8m-21 8-4 1M187 89l13-8"
          stroke="#41724a"
          strokeWidth="5"
        />
        <path
          d="M30 13q0 16-14 18 14 2 14 18 2-16 15-18-13-2-15-18ZM230 58q0 11-10 13 10 2 10 13 2-11 11-13-9-2-11-13Z"
          fill="#ffc852"
          strokeWidth="2"
        />
      </g>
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
      <path fill="#f7eed8" d="M19 26h42l6 40H13Z" />
      <path d="M30 32v-9a10 10 0 0 1 20 0v9M32 47v2m16-2v2m-13 6q5 5 10 0M9 21l-5-4m9-3-2-6m56 12 5-6" />
    </svg>
  );
}

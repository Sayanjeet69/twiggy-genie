import { memo } from "react";

// One ink for both editions. The curved engraving follows the dome's profile.
export const Cloche = memo(function Cloche() {
  return (
    <svg
      className="cloche"
      viewBox="0 0 460 344"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <defs>
        <path
          id="glint"
          d="M0-26C2-6 5-3 21 0 5 2 2 6 0 26-2 6-5 2-21 0-5-3-2-6 0-26Z"
        />
        <pattern
          id="engraving"
          patternUnits="userSpaceOnUse"
          width="4"
          height="4"
          patternTransform="rotate(34)"
        >
          <path d="M0 0V4" strokeWidth="1.6" />
        </pattern>
      </defs>

      {/* An elliptical serving platter with a fine double lip and turned foot. */}
      <g strokeWidth="1.65">
        <path d="M126 290q6 9 27 11c39 5 104 5 144-1q18-3 24-10" />
        <path
          d="M124 292q19 17 202 0l-8 5c-31 12-155 13-188 0Z"
          fill="currentColor"
        />
        <path d="M42 263c26 45 332 46 362-1" strokeWidth="2.4" />
        <path
          d="M46 267q134 45 350 1c-45 37-299 40-350-1Z"
          fill="url(#engraving)"
        />
        <ellipse cx="223" cy="261" rx="183" ry="23" strokeWidth="2.4" />
        <ellipse cx="223" cy="260" rx="176" ry="19" />
        <ellipse cx="223" cy="262" rx="143" ry="13" strokeWidth="1" />
        <path
          d="M87 263c2-10 195-19 260-4-85-9-201-7-260 4Zm-42 0q129 32 353 1c-34 21-304 23-353-1Z"
          fill="currentColor"
        />
        <path d="M136 266c31 7 155 4 177-2m-199 1 9 1" />
        <path
          d="M65 303h42m-15 5h99m-57 5h148m-218-2h16m159-3h114m-21-6h44"
          strokeWidth=".9"
        />
      </g>

      {/* The lifted cover. */}
      <g transform="rotate(17 238 174)">
        <g strokeWidth="2">
          <path d="M227 48c7-14-6-15-6-23 0-15 34-15 34 0 0 8-12 10-6 23Z" />
          <path
            d="M224 25c0-8 14-11 20-7-15-1-11 14-20 7Zm17 4q10-3 8-10 8 6-3 13l-1 14h-10Z"
            fill="currentColor"
          />
          <path d="M228 33q6 4 19 0m-15 5 1 6" />
          <ellipse cx="238" cy="48" rx="20" ry="4" fill="var(--canvas)" />
          <path
            d="M78 174C83 101 153 51 238 51s155 50 160 123Q238 203 78 174Z"
            fill="var(--canvas)"
            strokeWidth="2.8"
          />
        </g>
        <path
          fill="url(#engraving)"
          d="M80 173C85 103 153 53 238 53Q129 73 115 177ZM260 53Q374 66 397 173L245 187Q325 78 260 53Z"
        />
        <path
          d="M78 174Q240 183 398 174l-12 7q-158 19-308-7Z"
          fill="currentColor"
        />
        {Array.from({ length: 29 }, (_, i) => {
          const t = (i - 14) / 14;
          const weight = 0.55 + 1.6 * t * t;
          return (
            <path
              key={i}
              strokeWidth={weight}
              d={`M${238 + t * 35} ${54 + 6 * t * t}Q${238 + t * 144} ${74 - 9 * t * t} ${238 + t * 155} ${181 - 9 * t * t}`}
            />
          );
        })}
        <path
          d="M96 173Q100 100 207 60q-83 22-98 114Zm31-7q12-73 79-99-57 32-65 87Zm155-105q60 23 68 115l18-2Q349 77 282 61Zm-39-3q38 20 44 121l-6 1Q279 89 243 58Z"
          fill="currentColor"
        />
        <path
          d="M166 162q8-63 51-94-33 40-36 95Zm106-94q34 22 47 104l6-2q-16-82-53-102Z"
          fill="var(--canvas)"
          stroke="none"
        />
        <path
          d="M99 115q34-47 107-57m86 2q68 21 88 67M80 165q139 18 316 0"
          strokeWidth="1.6"
        />
        <path
          d="M73 171q139 17 330 0l5 5v9c-14 20-327 20-340 0v-9Z"
          strokeWidth="2.4"
          fill="var(--canvas)"
        />
        <path d="M69 176q144 23 338 0m-337 5q148 24 336 0" strokeWidth="1.5" />
        <ellipse
          cx="238"
          cy="185"
          rx="170"
          ry="16"
          strokeWidth="2"
          fill="var(--canvas)"
        />
        <ellipse cx="238" cy="184" rx="162" ry="12" fill="currentColor" />
        <path
          d="M99 186q67-17 271-6-175-6-271 6Z"
          fill="var(--canvas)"
          stroke="none"
        />
      </g>

      <g fill="currentColor">
        <use href="#glint" transform="translate(146 198) scale(1.3)" />
        <use href="#glint" transform="translate(208 218) scale(.62)" />
        <use href="#glint" transform="translate(85 173) scale(.48)" />
        <use href="#glint" transform="translate(384 77) scale(.95)" />
        <use href="#glint" transform="translate(414 106) scale(.4)" />
      </g>
      <path
        d="M46 125l-17-4m34-17L48 90m15 56-11 3m303 70 13 1m-26 8 12 5"
        strokeWidth="2.2"
      />
    </svg>
  );
});

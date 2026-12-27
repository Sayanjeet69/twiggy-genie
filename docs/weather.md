# Weather-aware suggestions

“Recommend something for today’s weather” answers with dishes that suit the current weather in the delivery city. Set `TWIGGY_WEATHER=open-meteo` to turn it on. Without it, or while the provider is down, suggestions follow the time of day and the user’s tastes, and Genie says that it cannot check the weather.

## Provider

[Open-Meteo](https://open-meteo.com/), checked on 27 December 2026 against its [terms](https://open-meteo.com/en/terms) and [pricing](https://open-meteo.com/en/pricing).

| Point       | Finding                                                                                                                                                                                                             |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Permitted   | Free for “private or non-profit websites or apps that do not have subscriptions or advertising”, and “for evaluation and prototyping”. Competitions are not mentioned. Twiggy has no ads, subscriptions or payments |
| Limits      | 600 calls a minute, 5,000 an hour, 10,000 a day, 300,000 a month. Twiggy makes at most 24 an hour in normal use, or 180 while the provider is down                                                                  |
| Key         | None is sent                                                                                                                                                                                                        |
| Attribution | CC BY 4.0. The reading is always shown with “Weather by Open-Meteo (CC BY 4.0)” and a link                                                                                                                          |
| Privacy     | Its logs may keep IP addresses and coordinates for 90 days. It sees only this server and the public centre of a city                                                                                                |
| Uptime      | No guarantee on the free tier                                                                                                                                                                                       |

A commercial release needs a paid plan. MET Norway was considered as a second source and left out: it needs a contact address in every request, and the fallback already covers an outage.

## What happens

`backend/catalogue/weather.ts` is the only code that talks to the provider. The address is fixed, redirects are refused and a request ends after two seconds. Temperature, rain, code and time are validated. A reading over an hour old is not used. Labels are Twiggy’s own words, so no provider text reaches the page or Genie.

A reading is kept for 15 minutes per city, and a failure for two. Simultaneous requests share one call. The cache is in memory and holds six cities at most. Ordinary messages look nothing up. The welcome page and a request about the weather do. No database transaction is open meanwhile. Checkout never uses weather.

| Weather | Rule                    | Examples from the catalogue                                  |
| ------- | ----------------------- | ------------------------------------------------------------ |
| Rain    | any rain or a rain code | Pav Bhaji, Medu Vada, Vada Pav, Veg Manchurian, Khichdi      |
| Hot     | 32°C or more            | Quinoa Salad, Sprouts Chaat, Bhel Puri, Lemon Rice, Rasmalai |
| Cool    | 18°C or less            | Dal Makhani, Rogan Josh, Idli Sambar, Khichdi, Prawn Curry   |
| Mild    | everything else         | Ordinary ranking                                             |

These are about what people like to eat, not about health.

Weather only chooses among dishes that already pass the diet, allergens, city, price, time and availability checks. A named dish wins over it. A suggestion never changes the cart. “Order something for this weather” stops at the usual review.

`backend/genie/weather.ts` takes weather words out of a message before any limit is read, so “in this heat” is not a wish for spicy food. A clause with a negative word is left whole, so an exclusion cannot be lost. No model is used. If the user says that it rains and the reading says otherwise, Genie follows the user and does not mention the reading.

## Evidence

`tests/weather.test.ts` uses fixtures only. A separate live check on 27 December 2026 read all six cities with six requests for 14 lookups. All were mild, 22 to 30°C, so rain, heat and cold were tested with fixtures and not seen live.

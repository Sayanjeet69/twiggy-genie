// What a member may see of a group order. Never a user ID, an address, a budget,
// or who has which restriction.
export type GroupItem = {
  dishId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  veg_type: string;
  allergens: string[];
  /** False when it breaks a limit of anyone in the group. */
  fits: boolean;
};
export type GroupPerson = {
  id: string;
  name: string;
  organizer: boolean;
  you: boolean;
  subtotal: number;
  items: GroupItem[];
};
export type GroupState = "OPEN" | "REVIEW" | "PLACED" | "CANCELLED" | "EXPIRED";
export type GroupView = {
  id: string;
  name: string;
  status: GroupState;
  revision: number;
  /** The viewer is the organizer. */
  organizer: boolean;
  city: string | null;
  restaurant: { id: string; name: string } | null;
  members: GroupPerson[];
  total: number;
  eta: number | null;
  warnings: string[];
  /** Each of these blocks the review. */
  problems: string[];
  inviteActive: boolean;
  inviteExpiresAt: string | Date | null;
  expiresAt: string | Date;
  /** Only the organizer gets the ID, because it opens the delivery address. */
  order?: { status: string; id?: string };
};
export type GroupSummary = {
  id: string;
  name: string;
  status: GroupState;
  organizer: boolean;
};
export type GroupInvitation = {
  name: string;
  organizer: string;
  members: number;
  restaurant: string | null;
  city: string | null;
  expiresAt: string | Date;
  joined: boolean;
  id?: string;
};

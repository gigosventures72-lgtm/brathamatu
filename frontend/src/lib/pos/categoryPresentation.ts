import {
  Apple,
  Beef,
  BookOpen,
  CakeSlice,
  Car,
  Coffee,
  Croissant,
  CupSoda,
  Drumstick,
  Fish,
  Fuel,
  Gift,
  Hammer,
  HeartPulse,
  House,
  Laptop,
  Package,
  Pill,
  Scissors,
  Shirt,
  ShoppingBasket,
  Sparkles,
  Sunrise,
  Tags,
  Utensils,
  Wrench,
  type LucideIcon,
} from "lucide-react";

const categoryIconRules: ReadonlyArray<readonly [RegExp, LucideIcon]> = [
  [/\b(beef|meat|butcher|steak|pork|lamb)\b/i, Beef],
  [/\b(chicken|poultry|fried)\b/i, Drumstick],
  [/\b(beverages?|drinks?|juices?|sodas?|water)\b/i, CupSoda],
  [/\b(breakfast|morning)\b/i, Sunrise],
  [/\b(fish|seafood)\b/i, Fish],
  [/\b(fast food|burger|sandwich)\b/i, Utensils],
  [/\b(dessert|cake|sweet|pastry)\b/i, CakeSlice],
  [/\b(bakery|bread|croissant)\b/i, Croissant],
  [/\b(coffee|tea|cafe|café)\b/i, Coffee],
  [/\b(fruit|produce|fresh|vegetable|grocery)\b/i, Apple],
  [/\b(ingredient|supply|materials)\b/i, Package],
  [/\b(pharmacy|medicine|medical|health)\b/i, Pill],
  [/\b(salon|beauty|hair|spa)\b/i, Scissors],
  [/\b(skincare|wellness)\b/i, Sparkles],
  [/\b(fashion|apparel|clothing|wear)\b/i, Shirt],
  [/\b(electronic|technology|computer|phone)\b/i, Laptop],
  [/\b(hardware|construction|tool|building)\b/i, Hammer],
  [/\b(auto|automotive|vehicle|spare part)\b/i, Car],
  [/\b(fuel|energy|petrol|gas)\b/i, Fuel],
  [/\b(book|stationery|office)\b/i, BookOpen],
  [/\b(gift|florist|flower)\b/i, Gift],
  [/\b(hotel|hospitality|room|accommodation)\b/i, House],
  [/\b(wholesale|warehouse|stock|inventory)\b/i, ShoppingBasket],
  [/\b(service|professional|consulting)\b/i, HeartPulse],
  [/\b(repair|maintenance)\b/i, Wrench],
];

const orderTypesByProfile: Record<string, string[]> = {
  restaurant: ["Dine in", "Takeaway", "Delivery", "Pickup", "Counter"],
  salon: ["Walk-in", "Appointment", "Home visit"],
  hotel: ["Room service", "Takeaway", "Delivery", "Pickup"],
  wholesale: ["Pickup", "Delivery", "Sales order"],
};

export function getCategoryIcon(name: string): LucideIcon {
  return categoryIconRules.find(([pattern]) => pattern.test(name))?.[1] ?? Tags;
}

export function getPosOrderTypes(profileKey: string | undefined): string[] {
  return orderTypesByProfile[profileKey ?? ""] ?? ["In-store", "Pickup", "Delivery"];
}

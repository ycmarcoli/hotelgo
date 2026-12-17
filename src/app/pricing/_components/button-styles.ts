/** Pill buttons in the HotelGo style. Shared by server and client components. */
const base =
  "inline-flex h-12 w-full items-center justify-center rounded-full border-2 border-[#121417] px-6 text-[15px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60";

export const buttonStyles = {
  primary: `${base} bg-[#121417] text-white hover:bg-[#2a2d31]`,
  secondary: `${base} bg-white text-[#121417] hover:bg-[#F7F7F4]`,
};

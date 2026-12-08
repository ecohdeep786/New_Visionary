import { createContext, useContext } from "react";
import { useAuth } from "@/lib/AuthContext";

export const googleColors = [
  { name: "blue", accent: "#0b57d2", light: "#e8f0fd" },
  { name: "green", accent: "#137333", light: "#e6f4ea" },
  { name: "amber", accent: "#8a5700", light: "#ffffff" },
  { name: "red", accent: "#b3261e", light: "#fce8e6" },
  { name: "purple", accent: "#7627bb", light: "#f3e8fd" },
  { name: "teal", accent: "#00796b", light: "#e0f2f1" },
];

const ThemeColorContext = createContext(googleColors[0]);

export function ThemeColorProvider({ children, accent }) {
  const { user } = useAuth();
  const preferredColor = accent ?? user?.preferences?.theme_color;
  const value = googleColors.find(color => color.name === preferredColor) || googleColors[0];
  return (
    <ThemeColorContext.Provider value={value}>
      {children}
    </ThemeColorContext.Provider>
  );
}

export function useThemeColor() {
  return useContext(ThemeColorContext);
}

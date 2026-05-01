import React from "react";
import ReactDOM from "react-dom/client";
import { WalletUi, createSolanaDevnet, createWalletUiConfig } from "@wallet-ui/react";

import { App } from "./App";
import "./styles.css";

const config = createWalletUiConfig({
  clusters: [
    createSolanaDevnet(
      import.meta.env.VITE_SOLANA_RPC_URL || "https://api.devnet.solana.com"
    )
  ]
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <WalletUi config={config}>
      <App />
    </WalletUi>
  </React.StrictMode>
);

/*
  aiEndpoint: the address of your Cloudflare Worker (see SETUP-AI.md).
  Leave it empty to hide the "Ask AI" button and the chat.
  ownerName: who family requests go to.
  tileBase: leave out or empty to serve the old-map pictures from the site's own maps/ folder. To serve them from a file
    store instead, put its address here (no trailing slash); the store must hold the same maps/ folder.
  Never put an API key in this file.
*/
window.ATLAS_CONFIG = {
  aiEndpoint: 'https://tripoli-atlas-ai.gsea2020.workers.dev',
  ownerName: 'Gordon'
};

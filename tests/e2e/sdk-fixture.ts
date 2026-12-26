export const SDK_CHROMIUM_HTML = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>SDK Chromium Fixture</title>
    <style>
      body { font-family: sans-serif; margin: 24px; }
      label, input, select, button, textarea { display: block; margin: 8px 0; }
      #status { margin-top: 16px; font-weight: 600; }
      #spacer { height: 1800px; }
    </style>
  </head>
  <body>
    <h1>SDK Chromium Fixture</h1>
    <label>Email <input id="email" type="email" aria-label="Email" /></label>
    <label>Message <textarea id="message" aria-label="Message"></textarea></label>
    <label>Shipping
      <select id="shipping" aria-label="Shipping">
        <option value="Standard">Standard</option>
        <option value="Express">Express</option>
      </select>
    </label>
    <label>Language
      <select id="language" aria-label="Language">
        <option value="EN">EN</option>
        <option value="ZH">ZH</option>
      </select>
    </label>
    <button id="search" type="button">Search</button>
    <button id="delete" type="button">Delete</button>
    <p id="status" data-status="idle">idle</p>
    <div id="spacer" aria-hidden="true"></div>
    <button id="submit" type="button">Submit</button>
    <script>
      var status = document.getElementById("status");
      var setStatus = function (value) {
        status.dataset.status = value;
        status.textContent = value;
      };
      document.getElementById("search").addEventListener("click", function () {
        setStatus("searched");
      });
      document.getElementById("submit").addEventListener("click", function () {
        setStatus("submitted");
      });
      document.getElementById("delete").addEventListener("click", function () {
        document.getElementById("delete").setAttribute("data-deleted", "true");
        setStatus("deleted");
      });
      document.getElementById("shipping").addEventListener("change", function () {
        setStatus("shipping:" + document.getElementById("shipping").value);
      });
    </script>
  </body>
</html>
`;

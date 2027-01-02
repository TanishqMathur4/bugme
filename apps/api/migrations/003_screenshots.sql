ALTER TABLE reports
  -- Set if the widget said an image will follow. Whoever has the token can see the image.
  ADD COLUMN screenshot_token text UNIQUE,
  ADD COLUMN screenshot_uploaded boolean NOT NULL DEFAULT false;

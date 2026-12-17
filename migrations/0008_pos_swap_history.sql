ALTER TABLE pos_orders
ADD COLUMN IF NOT EXISTS swap_history jsonb DEFAULT '[]'::jsonb;

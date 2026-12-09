-- A cleared detail price is recorded as null.
ALTER TABLE public.product_template_detail_price_history ALTER COLUMN new_price DROP NOT NULL;

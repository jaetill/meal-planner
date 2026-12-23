# jaetill-meal-planner S3 bucket — hosts the SPA + per-user save data.
# Origin for CloudFront distribution E301SUJKLJO7A7 (meals.jaetill.com).
#
# Per-bucket configurations are split into their own resources per Terraform
# AWS provider 4.x+ convention (aws_s3_bucket_*).

resource "aws_s3_bucket" "main" {
  bucket = "jaetill-meal-planner"
}

resource "aws_s3_bucket_public_access_block" "main" {
  bucket                  = aws_s3_bucket.main.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_cors_configuration" "main" {
  bucket = aws_s3_bucket.main.id

  cors_rule {
    allowed_headers = ["*"]
    allowed_methods = ["GET", "PUT", "POST", "DELETE"]
    allowed_origins = ["https://meals.jaetill.com", "http://localhost:5173"]
    expose_headers  = ["ETag"]
  }
}

resource "aws_s3_bucket_policy" "main" {
  bucket = aws_s3_bucket.main.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "AllowCloudFrontOAC"
        Effect    = "Allow"
        Principal = { Service = "cloudfront.amazonaws.com" }
        Action    = "s3:GetObject"
        Resource  = "${aws_s3_bucket.main.arn}/*"
        Condition = {
          StringEquals = {
            "AWS:SourceArn" = aws_cloudfront_distribution.main.arn
          }
        }
      },
      # CloudFront serves this bucket to anyone, with no sign-in. Deny everything
      # the browser does not load directly: these are read only by the Lambdas,
      # and users/{username}/ in particular has guessable paths that reveal
      # group ids. The browser needs only the site files, photos/, and the data
      # files under groups/{uuid}/. Explicit Deny overrides the Allow above.
      {
        Sid       = "DenyCloudFrontPrivateData"
        Effect    = "Deny"
        Principal = { Service = "cloudfront.amazonaws.com" }
        Action    = "s3:GetObject"
        Resource = [
          "${aws_s3_bucket.main.arn}/users/*",
          "${aws_s3_bucket.main.arn}/cook-sessions/*",
          "${aws_s3_bucket.main.arn}/incoming/*",
          "${aws_s3_bucket.main.arn}/codes/*",
          "${aws_s3_bucket.main.arn}/groups/*/info.json",
          "${aws_s3_bucket.main.arn}/feedback-contacts/*",
          # Pre-groups files, already migrated into a group.
          "${aws_s3_bucket.main.arn}/recipes.json",
          "${aws_s3_bucket.main.arn}/meal-plans.json",
        ]
        Condition = {
          StringEquals = {
            "AWS:SourceArn" = aws_cloudfront_distribution.main.arn
          }
        }
      }
    ]
  })
}